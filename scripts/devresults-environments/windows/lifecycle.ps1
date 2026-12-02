param($Request)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest

function Quote-Argument([string]$Value) { if($Value.Contains('"') -or $Value -match '[\r\n]'){Deny 'Unsupported process argument'};return '"'+$Value+'"' }
function Test-NativeMini($Manifest) { return $Manifest.PSObject.Properties.Name -contains 'sourceMode' -and $Manifest.sourceMode -eq 'native-windows' }
function Get-SupervisorExecutable($Manifest) { if(Test-NativeMini $Manifest){return 'C:\Program Files\PowerShell\7\pwsh.exe'};return (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') }
function Get-Control($Manifest) { return "$($Manifest.paths.windows).drenv-source\runner" }
function Get-State($Manifest) {
    $path=Join-Path (Get-Control $Manifest) 'state.json'
    if(-not(Test-Path -LiteralPath $path)){return $null}
    $stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
    $reader=[IO.StreamReader]::new($stream)
    try{$state=$reader.ReadToEnd() | ConvertFrom-Json}finally{$reader.Dispose();$stream.Dispose()}
    Assert-Owner $state $Manifest
    return $state
}
function Get-LastBootTime { return (Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime() }
function Test-Supervisor($State) {
    if($null -eq $State -or [int]$State.pid -le 0){return $false}
    $process=Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$State.pid)"
    if($null -eq $process){return $false}
    $live=Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
    if($null -eq $live){return $false}
    $start=$live.StartTime.ToUniversalTime().ToString('o')
    if($start -cne $State.processStartTime -or -not $process.CommandLine -or $process.CommandLine.IndexOf($State.request,[StringComparison]::OrdinalIgnoreCase) -lt 0){if($State.status -in @('stopped','built','failed','refreshed')){return $false};Deny 'Recorded supervisor PID has been reused or no longer matches its request; no process was killed.'}
    return $true
}
function Assert-Catalog($Manifest) {
    $exists=Invoke-Sql "SELECT name FROM sys.databases WHERE name=$(Sql-Literal $Manifest.catalog)"
    if($exists.Rows.Count -eq 0){return $false}
    $properties=Invoke-Sql "SELECT name,CONVERT(nvarchar(4000),value) AS value FROM sys.extended_properties WHERE class=0 AND name IN ('drenv.environmentId','drenv.ownerToken')" $Manifest.catalog
    $files=Invoke-Sql 'SELECT physical_name FROM sys.database_files' $Manifest.catalog
    Assert-CatalogMetadata $properties.Rows $files.Rows $Manifest
    return $true
}
function Assert-Runtime($Manifest) {
    $owner=Get-Json (Join-Path $Manifest.paths.runtime 'owner.json');Assert-Owner $owner $Manifest
    Assert-NoReparse $Manifest.paths.runtime
    $root=Split-Path -Parent (Split-Path -Parent $Manifest.paths.runtime)
    $claim=Get-Json (Join-Path $root "claims\$($Manifest.id).json");Assert-Owner $claim $Manifest
    if($claim.runtime -cne $Manifest.paths.runtime -or $claim.catalog -cne $Manifest.catalog -or (@($claim.ports)-join ',') -cne (@($Manifest.ports.https,$Manifest.ports.http,$Manifest.ports.blob,$Manifest.ports.queue,$Manifest.ports.table)-join ',')){Deny 'Runtime claim differs from manifest'}
}
function Get-OwnedTask($Manifest,$State) {
    $task=Get-ScheduledTask -TaskName "drenv-$($Manifest.id)-$($Manifest.ownerToken)" -ErrorAction SilentlyContinue
    if($null -eq $task){return $null}
    if($null -eq $State){Deny 'Scheduled task has no owned supervisor receipt'}
    $directory=Split-Path -Parent $State.request
    $expected='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File '+(Quote-Argument (Join-Path $directory 'supervisor.ps1'))+' -RequestPath '+(Quote-Argument $State.request)
    $executable=Get-SupervisorExecutable $Manifest
    if(@($task.Actions).Count -ne 1 -or $task.Actions[0].Execute -ine $executable -or $task.Actions[0].Arguments -cne $expected -or $task.Actions[0].WorkingDirectory -ine $directory -or @($task.Triggers | Where-Object {$null -ne $_}).Count -ne 0){Deny 'Scheduled task action differs from the exact owned supervisor request'}
    return $task
}
function Assert-SupervisorIdle($Manifest,$State) {
    $task=Get-OwnedTask $Manifest $State
    if(($null -ne $State -and $State.status -in @('queued','starting','running')) -or ($null -ne $task -and $task.State -in @('Queued','Running'))){Deny 'An owned task is queued/running or its launch is ambiguous; inspect the exact task and supervisor receipt before retry.'}
}
# A supervisor recorded before the last Windows restart cannot still be running, nor can its Job's children.
function Clear-PreBootSupervisor($Manifest,$State) {
    if($null -eq $State -or $State.status -notin @('queued','starting','running') -or -not $State.processStartTime){return $State}
    if([DateTimeOffset]::Parse($State.processStartTime).UtcDateTime -ge (Get-LastBootTime)){return $State}
    $task=Get-OwnedTask $Manifest $State
    if($null -ne $task -and $task.State -in @('Queued','Running')){return $State}
    $State.status=if($State.mode -eq 'runtime'){'stopped'}else{'failed'}
    $State | Add-Member -NotePropertyName interruptedByRestart -NotePropertyValue $true -Force
    Write-JsonAtomic (Join-Path (Get-Control $Manifest) 'state.json') $State
    return Get-State $Manifest
}
function Stop-OwnedSupervisor($Manifest) {
    $state=Clear-PreBootSupervisor $Manifest (Get-State $Manifest)
    [void](Get-OwnedTask $Manifest $state)
    if(Test-Supervisor $state) {
        if($state.mode -notin @('runtime','maintenance')){Deny 'An owned build is still active; wait for it to complete before changing the environment.'}
        Write-JsonAtomic (Join-Path (Split-Path -Parent $state.request) 'stop.json') @{ownerToken=$Manifest.ownerToken;runId=$state.runId}
        $stopped=$false
        for($attempt=0;$attempt -lt 100;$attempt++) {if(-not(Test-Supervisor $state)){$stopped=$true;break};Start-Sleep -Milliseconds 300}
        if(-not $stopped){Deny 'Owned supervisor did not stop within 30 seconds; inspect its exact task and receipt. No global process kill was attempted.'}
    }
    $finalState=Get-State $Manifest
    if($null -ne $finalState -and $finalState.status -in @('stopped','built','failed','refreshed')){for($attempt=0;$attempt -lt 30;$attempt++){$task=Get-OwnedTask $Manifest $finalState;if($null -eq $task -or $task.State -notin @('Queued','Running')){break};Start-Sleep -Milliseconds 100}}
    Assert-SupervisorIdle $Manifest (Get-State $Manifest)
    # Closing the owned job starts child termination; Windows may still expose their command lines briefly.
    $mayDrain=$null -ne $finalState -and [int]$finalState.pid -gt 0 -and $finalState.status -in @('stopped','built','failed','refreshed')
    for($attempt=0;$true;$attempt++) {
        try{Assert-NotInUse $Manifest;break}
        catch {
            if(-not $mayDrain -or $attempt -ge 30 -or $_.Exception.Message -notlike '*A process still references this environment;*'){throw}
            Start-Sleep -Milliseconds 100
        }
    }
    $ports=@($Manifest.ports.http,$Manifest.ports.https,$Manifest.ports.blob,$Manifest.ports.queue,$Manifest.ports.table)
    if(@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object {$_.LocalPort -in $ports}).Count){Deny 'Reserved ports still have listeners after owned stop; inspect actual ownership before continuing.'}
}
function Ensure-Azurite([string]$HostRoot) {
    $directory=Join-Path $HostRoot 'tools\azurite-3.37.0'
    Assert-NoReparse $directory $false
    $marker=Join-Path $directory 'drenv-tool.json'
    if(Test-Path -LiteralPath $directory){$owner=Get-Json $marker;if($owner.kind -cne 'drenv-azurite' -or $owner.version -cne '3.37.0'){Deny 'Personal Azurite directory is foreign'}}
    else{[void][IO.Directory]::CreateDirectory((Split-Path -Parent $directory));[void](New-Item -ItemType Directory -Path $directory);Write-JsonAtomic $marker @{kind='drenv-azurite';version='3.37.0'}}
    $package=Join-Path $directory 'node_modules\azurite\package.json'
    $entry=Join-Path $directory 'node_modules\azurite\dist\src\azurite.js'
    if(-not(Test-Path -LiteralPath $entry)) {
        $npm=Get-Command npm.cmd -ErrorAction Stop
        $old=$ErrorActionPreference;$ErrorActionPreference='Continue'
        try{& $npm.Source install --prefix $directory --ignore-scripts --no-audit --no-fund --save-exact azurite@3.37.0 *> $null;$code=$LASTEXITCODE}finally{$ErrorActionPreference=$old}
        if($code -ne 0){Deny 'Could not install owned Azurite 3.37.0; check npm connectivity and disk capacity.'}
    }
    if((Get-Json $package).version -cne '3.37.0' -or -not(Test-Path -LiteralPath $entry)){Deny 'Owned Azurite install is incomplete'}
    return $entry
}
function Start-OwnedSupervisor($Manifest,[string]$Mode,$Assets,$Commands=$null) {
    $state=Get-State $Manifest
    if(Test-Supervisor $state){Deny 'An owned supervisor is already active'}
    Assert-NotInUse $Manifest
    $control=Get-Control $Manifest
    [void][IO.Directory]::CreateDirectory($control)
    $runId=[guid]::NewGuid().ToString('N')
    $directory=Join-Path $control $runId
    [void](New-Item -ItemType Directory -Path $directory)
    [IO.File]::WriteAllText((Join-Path $directory 'supervisor.ps1'),$Assets.supervisor)
    [IO.File]::WriteAllText((Join-Path $directory 'OwnedJob.cs'),$Assets.job)
    $taskName="drenv-$($Manifest.id)-$($Manifest.ownerToken)"
    $requestPath=Join-Path $directory 'request.json'
    $task=Get-OwnedTask $Manifest $state
    if($null -ne $task) {
        for($attempt=0;$attempt -lt 30 -and $task.State -eq 'Running' -and -not(Test-Supervisor $state);$attempt++){Start-Sleep -Milliseconds 100;$task=Get-ScheduledTask -TaskName $taskName}
        Assert-SupervisorIdle $Manifest $state
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    $request=@{manifest=$Manifest;mode=$Mode;runId=$runId;state=(Join-Path $control 'state.json');stop=(Join-Path $directory 'stop.json');commands=$Commands}
    if($Mode -in @('runtime','maintenance')) {
        $request.node=if(Test-NativeMini $Manifest){((& mise where node@24)-join '').Trim()+'\node.exe'}else{(Get-Command node.exe).Source}
        $hostRoot=Split-Path -Parent (Split-Path -Parent $Manifest.paths.runtime)
        if($Mode -eq 'maintenance'){$dependencyLock=Enter-ProvisionLock $hostRoot;try{$request.azurite=Ensure-Azurite $hostRoot}finally{$dependencyLock.Dispose()}}else{$request.azurite=Ensure-Azurite $hostRoot}
        $request.iis='C:\Program Files\IIS Express\iisexpress.exe'
        if(-not(Test-Path -LiteralPath $request.iis)){Deny 'IIS Express is missing'}
    }
    if($Mode -eq 'maintenance'){$request.curl=(Get-Command curl.exe).Source;$request.refresh=$Assets.refresh}
    Write-JsonAtomic $requestPath $request
    # Save the exact task action before registration so a crash can be retried without adopting a task.
    Write-JsonAtomic (Join-Path $control 'state.json') @{environmentId=$Manifest.id;ownerToken=$Manifest.ownerToken;revision=$Manifest.revision;runId=$runId;mode=$Mode;status='queued';pid=0;processStartTime='';request=$requestPath;children=@()}
    $executable=Get-SupervisorExecutable $Manifest
    $action=New-ScheduledTaskAction -Execute $executable -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File '+(Quote-Argument (Join-Path $directory 'supervisor.ps1'))+' -RequestPath '+(Quote-Argument $requestPath)) -WorkingDirectory $directory
    $principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType S4U -RunLevel $(if((Test-NativeMini $Manifest) -and $Mode -eq 'build'){'Limited'}else{'Highest'})
    $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([timespan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Settings $settings | Out-Null
    Start-ScheduledTask -TaskName $taskName
    $limit=if($Mode -in @('build','maintenance')){7500}else{120}
    for($attempt=0;$attempt -lt $limit;$attempt++) {
        $current=Get-State $Manifest
        if($current.runId -cne $runId){Deny 'Supervisor run identity changed'}
        if($current.status -eq 'failed'){Deny ('Owned supervisor failed: '+$current.failure)}
        if($Mode -eq 'runtime' -and $current.status -eq 'running' -and (Test-Supervisor $current)){return $current}
        if($Mode -eq 'maintenance' -and $current.status -eq 'refreshed' -and -not(Test-Supervisor $current)){return $current}
        if($Mode -eq 'build' -and $current.status -eq 'built' -and -not(Test-Supervisor $current)){return $current}
        Start-Sleep -Milliseconds 500
    }
    Deny 'Supervisor did not reach the requested state; Windows Task Scheduler logon rights or dependency inspection may be required. Its task and receipt were preserved.'
}
function Get-BuildArtifacts($Manifest,[string]$Root) {
    $required=@('bin\DevResults.dll','bin\DevResults.Core.dll','bin\DevResults.Api.dll')
    $dist=Join-Path $Root 'Web\dist'
    $manifestPath=Join-Path $dist '.vite\manifest.json'
    if(Test-Path -LiteralPath $manifestPath) {
        # Vite can emit distinct keys differing only by case; PowerShell 5 JSON objects cannot.
        Add-Type -AssemblyName System.Web.Extensions
        $parser=[Web.Script.Serialization.JavaScriptSerializer]::new()
        $parser.MaxJsonLength=[int]::MaxValue
        $entries=$parser.DeserializeObject([IO.File]::ReadAllText($manifestPath))
        foreach($name in @('app','admin','publicApp','Public','Bootstrap_Custom','word.mhtml','viz')) {
            $matches=@($entries.GetEnumerator() | Where-Object {$_.Value.ContainsKey('name') -and $_.Value.name -ceq $name -and $_.Value.ContainsKey('isEntry') -and $_.Value.isEntry -eq $true})
            if($matches.Count -ne 1){Deny "Build manifest is missing a unique entry: $name"}
            if($name -notin @('admin','publicApp') -and (-not $matches[0].Value.ContainsKey('css') -or @($matches[0].Value.css).Count -eq 0)){Deny "Build manifest entry is missing styles: $name"}
        }
        foreach($property in $entries.GetEnumerator()) {
            $entry=$property.Value
            if(-not $entry.ContainsKey('file')){Deny 'Build manifest record is missing its output file'}
            $outputs=@($entry.file)
            foreach($field in @('css','assets')){if($entry.ContainsKey($field)){$outputs+=@($entry.$field)}}
            foreach($output in $outputs) {
                if($output -isnot [string] -or [string]::IsNullOrWhiteSpace($output) -or $output -match '(^[/\\]|:|(^|[/\\])\.\.([/\\]|$))'){Deny 'Build manifest output must be a relative path inside dist'}
                $required+=Join-Path 'Web\dist' $output
            }
            foreach($field in @('imports','dynamicImports')) {
                if($entry.ContainsKey($field)){foreach($reference in @($entry.$field)){if(-not $entries.ContainsKey($reference)){Deny "Build manifest import is missing: $reference"}}}
            }
        }
        $required+=@('Web\dist\css\word.mhtml.css','Web\dist\css\viz.css')
    } else {
        $required+=@('Web\dist\scripts\app.js','Web\dist\scripts\admin.js','Web\dist\scripts\prt.js','Web\dist\css\app.css','Web\dist\css\Public.css','Web\dist\css\Bootstrap_Custom.css','Web\dist\css\word.mhtml.css','Web\dist\css\viz.css','Web\dist\css\prt.css')
    }
    foreach($relative in $required){if(-not(Test-Path -LiteralPath (Join-Path $Root $relative) -PathType Leaf)){Deny "Build output is missing: $relative"}}
    $result=@()
    $files=@(Get-ChildItem -LiteralPath (Join-Path $Root 'bin'),(Join-Path $Root 'Web\dist') -File -Recurse -Force | Where-Object {$_.Name -cne 'Drenv.SchemaProbe.dll'} | Sort-Object FullName)
    foreach($file in $files){if($file.Attributes -band [IO.FileAttributes]::ReparsePoint){Deny 'Build artifacts contain a reparse point'};$result+=@{path=$file.FullName.Substring($Root.Length+1);sha256=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}}
    return ,$result
}
function Get-AppBuildRecipe([string]$ProcessArchitecture, [string]$NativeArchitecture) {
    if($ProcessArchitecture -eq 'ARM64' -or $NativeArchitecture -eq 'ARM64'){return 'msbuild-app-arm'}
    return 'msbuild-app'
}
# Reuse compiled server code only when the complete source delta affects browser assets.
function Test-ClientOnlyRevision([string]$Source,[string]$Previous,[string]$Current) {
    if($Previous -notmatch '^[a-f0-9]{40}$' -or $Current -notmatch '^[a-f0-9]{40}$'){return $false}
    try { & git -C $Source merge-base --is-ancestor $Previous $Current 2>$null } catch {return $false}
    if($LASTEXITCODE -ne 0){return $false}
    $changed=@(& git -C $Source diff --name-only $Previous $Current --)
    if($LASTEXITCODE -ne 0){return $false}
    foreach($path in $changed) {
        if($path -cmatch '^DevResults/Web/(Scripts|Css)/.+\.(ts|js|html|scss|css)$'){continue}
        if($path -cne 'DevResults/DevResults.vbproj'){return $false}
        $projectForms=@()
        foreach($revision in @($Previous,$Current)) {
            $raw=& git -C $Source show "${revision}:DevResults/DevResults.vbproj"
            if($LASTEXITCODE -ne 0){return $false}
            try {
                [xml]$project=$raw -join "`n"
                foreach($content in @($project.SelectNodes('//*[local-name()="Content"]'))) {
                    if($content.Include -cnotmatch '^Web[\\/](Scripts|Css)[\\/].+\.(ts|js|html|scss|css)$'){continue}
                    [void]$content.ParentNode.RemoveChild($content)
                }
                foreach($group in @($project.SelectNodes('//*[local-name()="ItemGroup" and not(node())]'))){[void]$group.ParentNode.RemoveChild($group)}
                $projectForms+=($project.OuterXml -replace '\s+/>','/>')
            } catch {return $false}
        }
        if($projectForms[0] -cne $projectForms[1]){return $false}
    }
    return $true
}
function Restore-GeneratorMetadata([string]$Path,[byte[]]$Before) {
    $original=[Text.Encoding]::UTF8.GetString($Before)
    $current=[Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes($Path))
    $pattern='(?m)^  "x-generator": "[^"\r\n]*",\r?$'
    $old=[regex]::Match($original,$pattern);$new=[regex]::Match($current,$pattern)
    if($old.Success -and $new.Success){$normalized=$current.Substring(0,$new.Index)+$old.Value+$current.Substring($new.Index+$new.Length);if($normalized.Replace("`r`n","`n") -ceq $original.Replace("`r`n","`n")){[IO.File]::WriteAllBytes($Path,$Before)}}
}
# Licensed docxtemplater archives must exist before pnpm reads their file: paths, so revisions that ship the
# repo's prepare script (as `just pnpm-install` does) run it first. Access URLs come from ~/.secrets at run time,
# because no Windows shell sources that file.
function Get-PackagesStep {
    return @'
$secrets=Join-Path $env:USERPROFILE '.secrets'
if(Test-Path -LiteralPath $secrets){foreach($line in [IO.File]::ReadAllLines($secrets)){if($line -match '^\s*(?:export\s+)?(DOCXTEMPLATER_[A-Z0-9_]+)=(.*)$'){Set-Item -Path ('Env:'+$Matches[1]) -Value $Matches[2].Trim().Trim('"',"'")}}}
if(Test-Path -LiteralPath 'scripts\prepare-docxtemplater.ts'){& node --experimental-strip-types scripts\prepare-docxtemplater.ts;if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}}
& pnpm install --frozen-lockfile;exit $LASTEXITCODE
'@
}
function Build-OwnedSource($Manifest,$Assets) {
    Stop-OwnedSupervisor $Manifest
    Assert-OwnedSource $Manifest
    $generator=Join-Path $Manifest.paths.windows 'DevResults\OpenApiSpec.txt'
    $generatorBefore=if((Test-NativeMini $Manifest) -and (Test-Path $generator)){[IO.File]::ReadAllBytes($generator)}else{$null}
    $control=Get-Control $Manifest;[void][IO.Directory]::CreateDirectory($control)
    $envFile=Join-Path $control 'build.env'
    $sourceEnv=if(Test-NativeMini $Manifest){Join-Path $Manifest.primarySource '.env.local'}else{'C:\Code\DevResults\.env.local'}
    if(-not(Test-Path -LiteralPath $sourceEnv)){Deny 'Primary build tool paths in .env.local are required'}
    $lines=@(Get-Content -LiteralPath $sourceEnv | Where-Object {$_ -match '^(MSBUILD|VSTEST)='})
    if($lines.Count -ne 2){Deny 'MSBUILD and VSTEST tool paths are required for the existing just recipes'}
    [IO.File]::WriteAllLines($envFile,$lines)
    $pwsh=if(Test-NativeMini $Manifest){'C:\Program Files\PowerShell\7\pwsh.exe'}else{(Get-Command pwsh.exe).Source}
    $commands=@()
    $steps=@('nuget','packages',(Get-AppBuildRecipe $env:PROCESSOR_ARCHITECTURE $env:PROCESSOR_ARCHITEW6432),'build-client')
    $previousBuild=Join-Path $control 'build.json'
    if(Test-Path -LiteralPath $previousBuild) {
        $receipt=Get-Json $previousBuild;Assert-Owner $receipt $Manifest
        if(Test-ClientOnlyRevision $Manifest.paths.windows $receipt.revision $Manifest.revision) {
            $allArtifacts=Get-BuildArtifacts $Manifest (Join-Path $Manifest.paths.windows 'DevResults')
            $actual=@($allArtifacts | Where-Object {$_.path -clike 'bin\*'})
            $recorded=@($receipt.artifacts | Where-Object {$_.path -clike 'bin\*'})
            $unchanged=$actual.Count -gt 0 -and $actual.Count -eq $recorded.Count
            foreach($artifact in $actual) {
                $match=@($recorded | Where-Object {$_.path -ceq $artifact.path -and $_.sha256 -ceq $artifact.sha256})
                if($match.Count -ne 1){$unchanged=$false}
            }
            if($unchanged){$steps=@('build-client')}
        }
    }
    foreach($step in $steps) {
        $text=if($step -eq 'packages'){Get-PackagesStep}else{'& just --dotenv-path '+(Quote-Argument $envFile)+' '+$step+'; exit $LASTEXITCODE'}
        if(Test-NativeMini $Manifest){$text="& { "+$text+" } *> "+(Quote-Argument (Join-Path $control ($step+'.log')));$text="& mise exec node@24 -- 'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -EncodedCommand "+[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($text))+";exit `$LASTEXITCODE"};$commands+=@{name=$step;executable=$pwsh;arguments='-NoProfile -NonInteractive -EncodedCommand '+[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($text))}
    }
    $completed=Start-OwnedSupervisor $Manifest 'build' $Assets $commands
    if($null -ne $generatorBefore){Restore-GeneratorMetadata $generator $generatorBefore}
    Assert-OwnedSource $Manifest
    Write-JsonAtomic (Join-Path $control 'build.json') @{environmentId=$Manifest.id;ownerToken=$Manifest.ownerToken;revision=$Manifest.revision;completedAt=[datetime]::UtcNow.ToString('o');runId=$completed.runId;artifacts=(Get-BuildArtifacts $Manifest (Join-Path $Manifest.paths.windows 'DevResults'))}
}
function Assert-Build($Manifest,[string]$Deployment) {
    $receipt=Get-Json (Join-Path (Get-Control $Manifest) 'build.json');Assert-Owner $receipt $Manifest
    if($receipt.revision -cne $Manifest.revision){Deny 'Build receipt is stale for this source revision'}
    $actual=Get-BuildArtifacts $Manifest $Deployment
    if($actual.Count -ne @($receipt.artifacts).Count){Deny 'Build or deployment artifact set changed after the verified build'}
    foreach($artifact in $actual){$recorded=@($receipt.artifacts | Where-Object {$_.path -ceq $artifact.path});if($recorded.Count -ne 1 -or $recorded[0].sha256 -cne $artifact.sha256){Deny 'Build or deployment artifacts changed after the verified build'}}
}
function Test-OwnedSchema($Manifest,$Assets) {
    Assert-Runtime $Manifest
    Stop-OwnedSupervisor $Manifest
    Assert-OwnedSource $Manifest
    if(-not(Assert-Catalog $Manifest)){Deny 'Owned restored catalog is missing'}
    $web=Join-Path $Manifest.paths.runtime 'web'
    $deployment=Get-Json (Join-Path $web '.drenv-deployment.json');Assert-Owner $deployment $Manifest
    if($deployment.state -cne 'ready' -or $deployment.revision -cne $Manifest.revision){Deny 'Owned deployment is incomplete or stale'}
    Assert-Build $Manifest $web
    [xml]$settings=[IO.File]::ReadAllText((Join-Path $web 'SecureSettings.config'))
    if($settings.SelectSingleNode('/appSettings/add[@key="AutoDbRefresh.Enabled"]').GetAttribute('value') -cne 'false'){Deny 'Automatic database refresh must stay disabled'}
    [xml]$webConfig=[IO.File]::ReadAllText((Join-Path $web 'Web.config'))
    $server=$webConfig.SelectSingleNode('/configuration/system.webServer')
    $protocol=$server.SelectSingleNode('httpProtocol')
    if($null -eq $protocol){$protocol=$webConfig.CreateElement('httpProtocol');[void]$server.AppendChild($protocol)}
    $headers=$protocol.SelectSingleNode('customHeaders')
    if($null -eq $headers){$headers=$webConfig.CreateElement('customHeaders');[void]$protocol.AppendChild($headers)}
    foreach($pair in @(@('X-Drenv-Environment',$Manifest.id),@('X-Drenv-Revision',$Manifest.revision))){foreach($old in @($headers.SelectNodes('add') | Where-Object {$_.GetAttribute('name') -ceq $pair[0]})){[void]$headers.RemoveChild($old)};$node=$webConfig.CreateElement('add');$node.SetAttribute('name',$pair[0]);$node.SetAttribute('value',$pair[1]);[void]$headers.AppendChild($node)}
    $webConfig.Save((Join-Path $web 'Web.config'))
    $bin=Join-Path $web 'bin'
    $assembly=Join-Path $bin 'Drenv.SchemaProbe.dll'
    $probeMarker=Join-Path $Manifest.paths.runtime 'schema-probe.json'
    if(Test-Path -LiteralPath $assembly){$previous=Get-Json $probeMarker;Assert-Owner $previous $Manifest;if((Get-FileHash -LiteralPath $assembly -Algorithm SHA256).Hash -cne $previous.sha256){Deny 'Existing schema probe assembly is foreign or changed'};Remove-Item -LiteralPath $assembly}
    Add-Type -TypeDefinition $Assets.schema -ReferencedAssemblies @('System.Web.dll') -OutputAssembly $assembly
    Write-JsonAtomic $probeMarker @{environmentId=$Manifest.id;ownerToken=$Manifest.ownerToken;sha256=(Get-FileHash -LiteralPath $assembly -Algorithm SHA256).Hash}
    Add-Type -AssemblyName System.Web
    $probeAssembly=[Reflection.Assembly]::LoadFrom($assembly)
    $probe=[Web.Hosting.ApplicationHost]::CreateApplicationHost($probeAssembly.GetType('DrenvSchemaProbe'),'/',$web)
    try{$computed=$probe.Compute()}finally{$probe.Shutdown()}
    $table=Invoke-Sql "SELECT _Value FROM dbo._Global WHERE _Key=N'SchemaHash'" $Manifest.catalog
    if($computed -cnotmatch '^[a-f0-9]{64}$' -or $table.Rows.Count -ne 1 -or $table.Rows[0]._Value -cne $computed){Deny 'Built application schema differs from restored SQL; no runtime was started and no database was upgraded.'}
    Write-JsonAtomic (Join-Path $Manifest.paths.runtime 'schema.json') @{environmentId=$Manifest.id;ownerToken=$Manifest.ownerToken;revision=$Manifest.revision;schemaHash=$computed;snapshotRevision=(Get-Json (Join-Path $Manifest.paths.runtime 'provision-journal.json')).snapshot.revision;verifiedAt=[datetime]::UtcNow.ToString('o');artifacts=(Get-BuildArtifacts $Manifest $web)}
}
function Assert-NoDatabaseWriters($Manifest) {
    $sessions=Invoke-Sql "SELECT session_id FROM sys.dm_exec_sessions WHERE database_id=DB_ID($(Sql-Literal $Manifest.catalog)) AND session_id<>@@SPID" $Manifest.catalog
    if($sessions.Rows.Count -gt 0){Deny 'Other SQL sessions still use the owned catalog; coordinate those writers before snapshot/reset/remove.'}
}
function Recover-OwnedSnapshot($Manifest) {
    $path=Join-Path $Manifest.paths.runtime 'snapshot-state.json'
    if(-not(Test-Path -LiteralPath $path)){return}
    $stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
    $reader=[IO.StreamReader]::new($stream)
    try{$state=$reader.ReadToEnd() | ConvertFrom-Json}finally{$reader.Dispose();$stream.Dispose()}
    Assert-Owner $state $Manifest
    if($state.phase -ne 'capturing'){return}
    $process=Get-Process -Id $state.pid -ErrorAction SilentlyContinue
    if($null -ne $process){Deny 'Recorded snapshot process is still alive or its PID was reused; recovery refused'}
    if(-not(Assert-Catalog $Manifest)){Deny 'Snapshot recovery requires the owned catalog'}
    [void](Invoke-Sql "ALTER DATABASE $(Sql-Identifier $Manifest.catalog) SET READ_WRITE WITH NO_WAIT")
    Write-JsonAtomic $path @{environmentId=$Manifest.id;ownerToken=$Manifest.ownerToken;phase='recovered';snapshotRevision=$state.snapshotRevision;buildRevision=$Manifest.revision}
}
# Snapshots are immutable. Deny in-place writes to every file below the directory, so a stray formatter or editor fails instead of changing hashed bytes. Reads, new files and deletion still work, and Copy-Item does not carry the rule to restored copies.
function Protect-SnapshotFiles([string]$Directory) {
    & icacls $Directory /deny '*S-1-1-0:(OI)(IO)(WD,AD,WEA,WA)' | Out-Null
    if($LASTEXITCODE -ne 0){Deny 'Could not write-protect snapshot files'}
}
function Snapshot-OwnedData($Manifest) {
    Assert-Runtime $Manifest
    Stop-OwnedSupervisor $Manifest
    if(-not(Assert-Catalog $Manifest)){Deny 'Owned catalog is missing'}
    Assert-NoDatabaseWriters $Manifest
    Recover-OwnedSnapshot $Manifest
    $root=Split-Path -Parent (Split-Path -Parent $Manifest.paths.runtime)
    $directory=Join-Path $root "snapshots\$($Manifest.id)\$([guid]::NewGuid().ToString('N'))"
    [void][IO.Directory]::CreateDirectory($directory)
    Write-JsonAtomic (Join-Path $directory 'owner.json') @{environmentId=$Manifest.id;ownerToken=$Manifest.ownerToken}
    $service=Get-CimInstance Win32_Service -Filter "Name='MSSQLSERVER'"
    & icacls $directory /grant "$($service.StartName):(OI)(CI)F" | Out-Null
    if($LASTEXITCODE -ne 0){Deny 'Could not grant snapshot directory access to SQL Server'}
    $catalog=Sql-Identifier $Manifest.catalog
    $backup=Join-Path $directory 'database.bak'
    $blobs=Join-Path $directory 'blobs'
    $started=[datetime]::UtcNow.ToString('o')
    $readOnly=$false
    $snapshotState=Join-Path $Manifest.paths.runtime 'snapshot-state.json'
    Write-JsonAtomic $snapshotState @{environmentId=$Manifest.id;ownerToken=$Manifest.ownerToken;phase='capturing';pid=$PID;processStartTime=(Get-Process -Id $PID).StartTime.ToUniversalTime().ToString('o');snapshotRevision=$Manifest.revision;buildRevision=$Manifest.revision;path=$directory}
    try {
        [void](Invoke-Sql "ALTER DATABASE $catalog SET READ_ONLY WITH NO_WAIT")
        $readOnly=$true
        [void](Invoke-Sql "BACKUP DATABASE $catalog TO DISK=$(Sql-Literal $backup) WITH COPY_ONLY,CHECKSUM")
        [void][IO.Directory]::CreateDirectory($blobs)
        Get-ChildItem -LiteralPath (Join-Path $Manifest.paths.runtime 'blobs') -Force | Copy-Item -Destination $blobs -Recurse -Force
        $digest=Get-BlobDigest $blobs
        $files=Invoke-Sql "RESTORE FILELISTONLY FROM DISK=$(Sql-Literal $backup)"
        [long]$allocated=0;foreach($file in $files.Rows){$allocated+=[long]$file.Size}
        $schema=Invoke-Sql "SELECT _Value FROM dbo._Global WHERE _Key=N'SchemaHash'" $Manifest.catalog
        if($schema.Rows.Count -ne 1){Deny 'Owned catalog has no unique schema hash'}
        $receipt=@{version=1;sourceDatabase=$Manifest.catalog;sourceInstance=$Manifest.data.instance;revision=$Manifest.revision;schemaHash=[string]$schema.Rows[0]._Value;coordination=@{method='writers-paused';startedAt=$started;completedAt=[datetime]::UtcNow.ToString('o');evidence='Owned supervisor stopped, no other SQL sessions, owned catalog held read-only during SQL and blob capture'};sql=@{path=$backup;sha256=(Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash.ToLowerInvariant();allocatedBytes=$allocated};blobs=@{path=$blobs;sha256=$digest.sha256;bytes=$digest.bytes}}
        Write-JsonAtomic (Join-Path $directory 'snapshot.json') $receipt
        Protect-SnapshotFiles $directory
        return $receipt
    } finally {if($readOnly){[void](Invoke-Sql "ALTER DATABASE $catalog SET READ_WRITE WITH NO_WAIT")};Write-JsonAtomic $snapshotState @{environmentId=$Manifest.id;ownerToken=$Manifest.ownerToken;phase='stopped';snapshotRevision=$Manifest.revision;buildRevision=$Manifest.revision;path=$directory}}
}
function Initialize-OwnedEndpoints($Manifest) {
    $root=Split-Path -Parent (Split-Path -Parent $Manifest.paths.runtime)
    if(Test-NativeMini $Manifest){Assert-TlsBinding $Manifest;return}
    Assert-TlsBinding $Manifest
    $claims=@(Get-ChildItem -LiteralPath (Join-Path $root 'claims') -Filter '*.json' | ForEach-Object {Get-Json $_.FullName})
    Assert-NoForeignPorts $Manifest $claims $true
    Ensure-OwnedFirewall $Manifest (Get-SshPeer)
}
function Get-SshPeer {
    $fields=@($env:SSH_CONNECTION -split ' ')
    $address=$null
    if($fields.Count -ne 4 -or -not [Net.IPAddress]::TryParse($fields[0],[ref]$address)){Deny 'Owned firewall access requires a verified SSH client address'}
    return $address.ToString()
}
function Get-OwnedFirewall($Manifest) {
    $name="drenv-$($Manifest.id)-$($Manifest.ownerToken)-https"
    $rules=@(Get-NetFirewallRule -PolicyStore PersistentStore | Where-Object {$_.Name -ceq $name})
    $receiptPath=Join-Path $Manifest.paths.runtime 'firewall.json'
    if(-not(Test-Path -LiteralPath $receiptPath)){if($rules.Count){Deny 'Existing firewall rule has no owned receipt'};return $null}
    Assert-NoReparse $receiptPath
    $receipt=Get-Json $receiptPath;Assert-Owner $receipt $Manifest
    $address=$null
    if($receipt.name -cne $name -or $receipt.port -ne $Manifest.ports.https -or -not [Net.IPAddress]::TryParse($receipt.peer,[ref]$address) -or $address.ToString() -cne $receipt.peer){Deny 'Owned firewall receipt differs from manifest'}
    if(-not $rules.Count){return $null}
    if($rules.Count -ne 1){Deny 'Owned firewall rule is ambiguous'}
    $rule=$rules[0]
    $port=$rule|Get-NetFirewallPortFilter;$addresses=$rule|Get-NetFirewallAddressFilter
    $application=$rule|Get-NetFirewallApplicationFilter;$service=$rule|Get-NetFirewallServiceFilter
    $interface=$rule|Get-NetFirewallInterfaceFilter;$type=$rule|Get-NetFirewallInterfaceTypeFilter
    $security=$rule|Get-NetFirewallSecurityFilter
    if($rule.Description -cne "drenv:$($Manifest.id):$($Manifest.ownerToken)" -or $rule.DisplayName -cne "drenv $($Manifest.id) HTTPS" -or $rule.Group -cne 'drenv' -or [int]$rule.Direction -ne 1 -or [int]$rule.Action -ne 2 -or [int]$rule.Enabled -ne 1 -or [int]$rule.Profile -ne 0 -or [int]$rule.EdgeTraversalPolicy -ne 0 -or [int]$rule.PolicyStoreSourceType -ne 1){Deny 'Owned firewall rule identity or policy changed'}
    if($port.Protocol -cne 'TCP' -or ($port.LocalPort -join ',') -cne [string]$Manifest.ports.https -or ($port.RemotePort -join ',') -cne 'Any' -or ($addresses.LocalAddress -join ',') -cne 'Any' -or ($addresses.RemoteAddress -join ',') -cne $receipt.peer){Deny 'Owned firewall endpoint filters changed'}
    if($application.Program -cne 'Any' -or $application.Package -or $service.Service -cne 'Any' -or ($interface.InterfaceAlias -join ',') -cne 'Any' -or [int]$type.InterfaceType -ne 0 -or [int]$security.Authentication -ne 0 -or [int]$security.Encryption -ne 0 -or $security.OverrideBlockRules -or $security.LocalUser -cne 'Any' -or $security.RemoteUser -cne 'Any' -or $security.RemoteMachine -cne 'Any'){Deny 'Owned firewall application or security filters changed'}
    return $rule
}
function Ensure-OwnedFirewall($Manifest,[string]$Peer) {
    $address=$null
    if(-not [Net.IPAddress]::TryParse($Peer,[ref]$address) -or $address.ToString() -cne $Peer){Deny 'Owned firewall requires a single SSH client IP'}
    $rule=Get-OwnedFirewall $Manifest
    $name="drenv-$($Manifest.id)-$($Manifest.ownerToken)-https"
    $receiptPath=Join-Path $Manifest.paths.runtime 'firewall.json'
    if(Test-Path -LiteralPath $receiptPath){$receipt=Get-Json $receiptPath;if($receipt.peer -cne $Peer){Deny 'SSH client changed from the owned firewall receipt; inspect the existing rule before changing access'}}
    else{Write-JsonAtomic $receiptPath @{environmentId=$Manifest.id;ownerToken=$Manifest.ownerToken;name=$name;port=$Manifest.ports.https;peer=$Peer}}
    if($null -eq $rule){New-NetFirewallRule -Name $name -DisplayName "drenv $($Manifest.id) HTTPS" -Description "drenv:$($Manifest.id):$($Manifest.ownerToken)" -Group drenv -Direction Inbound -Action Allow -Enabled True -Profile Any -Protocol TCP -LocalPort $Manifest.ports.https -RemoteAddress $Peer -EdgeTraversalPolicy Block -PolicyStore PersistentStore | Out-Null}
    [void](Get-OwnedFirewall $Manifest)
}
function Remove-OwnedFirewall($Manifest) {
    $rule=Get-OwnedFirewall $Manifest
    if($null -ne $rule){$rule|Remove-NetFirewallRule}
    $receiptPath=Join-Path $Manifest.paths.runtime 'firewall.json'
    if(Test-Path -LiteralPath $receiptPath){Remove-Item -LiteralPath $receiptPath}
}
function Assert-RemovalPreflight($Manifest,[bool]$Complete) {
    $root=Split-Path -Parent (Split-Path -Parent $Manifest.paths.runtime)
    $runtimeExists=Test-Path -LiteralPath $Manifest.paths.runtime
    $catalogExists=Assert-Catalog $Manifest
    if($runtimeExists){Assert-Runtime $Manifest}
    elseif($catalogExists){Deny 'Catalog exists without the owned runtime directory; inspect interrupted removal'}
    if($catalogExists){Assert-NoDatabaseWriters $Manifest}
    foreach($name in @('sql','blobs','cache','temp','mail','output')){Assert-NoReparse (Join-Path $Manifest.paths.runtime $name)}
    if(-not $Complete){return}
    [void](Get-OwnedFirewall $Manifest)
    $binding=(& netsh http show sslcert "ipport=0.0.0.0:$($Manifest.ports.https)") -join "`n"
    if($LASTEXITCODE -eq 0){Assert-TlsBinding $Manifest}
    $claim=Join-Path $root "claims\$($Manifest.id).json"
    if(Test-Path -LiteralPath $claim){Assert-NoReparse $claim;Assert-Owner (Get-Json $claim) $Manifest}
    $state=Get-State $Manifest
    Assert-SupervisorIdle $Manifest $state
    $sourceClaim="$($Manifest.paths.windows).drenv-source"
    if(Test-Path -LiteralPath $sourceClaim){Assert-NoReparse $sourceClaim;Assert-Owner (Get-Json (Join-Path $sourceClaim 'owner.json')) $Manifest}
    if(Test-Path -LiteralPath $Manifest.paths.windows){
        Assert-NoReparse $Manifest.paths.windows $false
        Assert-OwnedSource $Manifest
        $dirty=(& git -C $Manifest.paths.windows status --porcelain --untracked-files=all) -join ''
        if($LASTEXITCODE -ne 0 -or $dirty){Deny 'Windows source has uncommitted work; preserve it before removal'}
    }
}
# Unlink junctions without following their targets, including dependencies past MAX_PATH.
function Remove-SourceLinks([string]$Root) {
    Assert-NoReparse $Root $false
    $pending=[Collections.Generic.Stack[string]]::new()
    $pending.Push('\\?\'+[IO.Path]::GetFullPath($Root))
    while($pending.Count) {
        $directory=[IO.DirectoryInfo]::new($pending.Pop())
        if($directory.Attributes -band [IO.FileAttributes]::ReparsePoint){Deny 'Source directory changed to a junction'}
        foreach($entry in $directory.EnumerateFileSystemInfos()) {
            if(($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
                if(($entry.Attributes -band [IO.FileAttributes]::Directory) -ne 0){[IO.Directory]::Delete($entry.FullName,$false)}else{[IO.File]::Delete($entry.FullName)}
            } elseif(($entry.Attributes -band [IO.FileAttributes]::Directory) -ne 0){$pending.Push($entry.FullName)}
        }
    }
}
function Remove-OwnedData($Manifest,[bool]$Complete) {
    Stop-OwnedSupervisor $Manifest
    Assert-RemovalPreflight $Manifest $Complete
    $root=Split-Path -Parent (Split-Path -Parent $Manifest.paths.runtime)
    $runtimeExists=Test-Path -LiteralPath $Manifest.paths.runtime
    $catalogExists=Assert-Catalog $Manifest
    if($runtimeExists){Assert-Runtime $Manifest}
    elseif($catalogExists){Deny 'Catalog exists without the owned runtime directory; inspect interrupted removal'}
    if($Complete){Remove-OwnedFirewall $Manifest}
    if($catalogExists) {Assert-NoDatabaseWriters $Manifest;[void](Invoke-Sql "DROP DATABASE $(Sql-Identifier $Manifest.catalog)")}
    if($runtimeExists) {
        foreach($name in @('sql','blobs','cache','temp','mail','output')) {
            $path=Join-Path $Manifest.paths.runtime $name
            Assert-NoReparse $path
            if(Test-Path -LiteralPath $path){Get-ChildItem -LiteralPath $path -Force | Remove-Item -Recurse -Force}
        }
        if($Complete) {
            $binding=(& netsh http show sslcert "ipport=0.0.0.0:$($Manifest.ports.https)") -join "`n"
            if($LASTEXITCODE -eq 0){Assert-TlsBinding $Manifest;& netsh http delete sslcert "ipport=0.0.0.0:$($Manifest.ports.https)" | Out-Null;if($LASTEXITCODE -ne 0){Deny 'Owned TLS binding removal failed'}}
            Remove-Item -LiteralPath $Manifest.paths.runtime -Recurse -Force
        }
    }
    if($Complete) {
        $claim=Join-Path $root "claims\$($Manifest.id).json"
        if(Test-Path -LiteralPath $claim){Assert-Owner (Get-Json $claim) $Manifest;Remove-Item -LiteralPath $claim}
        $state=Get-State $Manifest
        $taskName="drenv-$($Manifest.id)-$($Manifest.ownerToken)"
        $task=Get-OwnedTask $Manifest $state
        if($null -ne $task){Assert-SupervisorIdle $Manifest $state;Unregister-ScheduledTask -TaskName $taskName -Confirm:$false}
        $sourceClaim="$($Manifest.paths.windows).drenv-source"
        if(Test-Path -LiteralPath $Manifest.paths.windows) {
            Assert-OwnedSource $Manifest
            $dirty=(& git -C $Manifest.paths.windows status --porcelain --untracked-files=all) -join ''
            if($LASTEXITCODE -ne 0 -or $dirty){Deny 'Windows source has uncommitted work; preserve it before removal'}
            Remove-SourceLinks $Manifest.paths.windows
            # Git's deletion can fail halfway through ignored dependencies even on long-path-enabled hosts.
            [IO.Directory]::Delete(('\\?\'+[IO.Path]::GetFullPath($Manifest.paths.windows)),$true)
        }
        if(Test-Path -LiteralPath $sourceClaim){
            Assert-NoReparse $sourceClaim;Assert-Owner (Get-Json (Join-Path $sourceClaim 'owner.json')) $Manifest
            & git -C (Join-Path $sourceClaim 'repository.git') worktree prune --expire now
            if($LASTEXITCODE -ne 0){Deny 'Windows source worktree pruning failed; preserved ownership receipt'}
            Remove-Item -LiteralPath $sourceClaim -Recurse -Force
        }
    }
}

function Assert-EmptyReservation($Manifest) {
    $root=Split-Path -Parent (Split-Path -Parent $Manifest.paths.runtime)
    foreach($path in @($Manifest.paths.windows,"$($Manifest.paths.windows).drenv-source",$Manifest.paths.runtime,(Join-Path $root "claims\$($Manifest.id).json"))) {
        if(Test-Path -LiteralPath $path){Deny 'Resources exist without a verified source revision; preserve them and inspect interrupted pairing before removal.'}
    }
    [void](Get-OwnedFirewall $Manifest)
    $catalog=Invoke-Sql "SELECT name FROM sys.databases WHERE name=$(Sql-Literal $Manifest.catalog)"
    if($catalog.Rows.Count){Deny 'SQL catalog exists without a verified source revision; no data was removed.'}
    if($null -ne (Get-OwnedTask $Manifest $null)){Deny 'Scheduled task exists without a verified source revision.'}
    Assert-NotInUse $Manifest
    Assert-NoForeignPorts $Manifest @() $false
}

$lock=$null
$sourceLock=$null
$operationMutex=$null
$ownsMutex=$false
try {
    $m=$Request.manifest
    $revision=if($m.PSObject.Properties.Name -contains 'revision'){[string]$m.revision}else{''}
    if($m.id -cnotmatch '^[a-z][a-z0-9-]{0,39}$' -or $m.catalog -cnotmatch '^drenv_[a-z0-9_]+$' -or ($Request.operation -notin @('status','stop','recover','remove') -and $revision -cnotmatch '^[a-f0-9]{40}$') -or ($Request.operation -eq 'remove' -and $revision -and $revision -cnotmatch '^[a-f0-9]{40}$')){Deny 'Invalid lifecycle identity or revision'}
    [void][guid]::Parse($m.ownerToken)
    Assert-NativePath $m.paths.windows;Assert-NativePath $m.paths.runtime
    Assert-NoReparse $m.paths.windows $false;Assert-NoReparse "$($m.paths.windows).drenv-source" $false
    $root=Split-Path -Parent (Split-Path -Parent $m.paths.runtime)
    if($m.paths.runtime -cne (Join-Path $root "runtime\$($m.id)") -or $m.paths.windows -cne (Join-Path $root "source\$($m.id)")){Deny 'Lifecycle paths do not match the personal environment mapping'}
    $operationMutex=[Threading.Mutex]::new($false,"Global\drenv-lifecycle-$($m.ownerToken)")
    try{$ownsMutex=$operationMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$ownsMutex=$true}
    if(-not $ownsMutex){Deny 'A Windows lifecycle operation still owns this environment; wait for its receipt before retry'}
    if($Request.operation -eq 'remove' -and -not $revision) {
        if(Test-Path -LiteralPath $root){$lock=(Enter-ProvisionLock $root)}
        Assert-EmptyReservation $m
        @{ok=$true;environmentId=$m.id;ownerToken=$m.ownerToken;status='removed'} | ConvertTo-Json -Compress
        return
    }
    if($Request.operation -notin @('status','stop','build','schema','refresh-db')){$lock=(Enter-ProvisionLock $root)}
    $result=@{ok=$true;environmentId=$m.id;ownerToken=$m.ownerToken;status='stopped'}
    switch($Request.operation) {
        'status' {$state=Get-State $m;if(Test-Supervisor $state){$result.status=$state.status}else{Assert-SupervisorIdle $m $state;$result.status='stopped'};$result.supervisor=$state}
        'stop' {Stop-OwnedSupervisor $m}
        'build' {Build-OwnedSource $m $Request.assets;$result.status='built'}
        'refresh-db' {Refresh-OwnedDatabase $m $Request.assets;$result.status='schema-verified'}
        'schema' {Test-OwnedSchema $m $Request.assets;$result.status='schema-verified'}
        'start' {
            $state=Get-State $m
            if((Test-Supervisor $state) -and $state.mode -eq 'runtime' -and $state.status -eq 'running'){Assert-Runtime $m;if(-not(Test-NativeMini $m)){Ensure-OwnedFirewall $m (Get-SshPeer)};$result.status='running';break}
            Test-OwnedSchema $m $Request.assets
            Initialize-OwnedEndpoints $m
            $started=Start-OwnedSupervisor $m 'runtime' $Request.assets
            $result.status=$started.status
        }
        'snapshot' {$result.snapshot=Snapshot-OwnedData $m}
        'recover' {
            $sourceClaim="$($m.paths.windows).drenv-source"
            if(Test-Path -LiteralPath $sourceClaim){Assert-Owner (Get-Json (Join-Path $sourceClaim 'owner.json')) $m;$sourceLock=[IO.File]::Open((Join-Path $sourceClaim 'operation.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)}
            Stop-OwnedSupervisor $m
            if(Test-Path -LiteralPath $m.paths.runtime){Assert-Runtime $m;[void](Assert-Catalog $m);Recover-OwnedSnapshot $m}
            $result.status='recovered'
        }
        'reset' {Remove-OwnedData $m $false}
        'preflight-remove' {Assert-RemovalPreflight $m $true;$result.status='preflight-verified'}
        'remove' {Remove-OwnedData $m $true;$result.status='removed'}
        default {Deny 'Unknown lifecycle operation'}
    }
    $result | ConvertTo-Json -Compress -Depth 30
} catch {
    $message='Windows lifecycle failed ('+$_.Exception.GetType().Name+', script line '+$_.InvocationInfo.ScriptLineNumber+'); inspect owned receipts and host prerequisites. Raw diagnostics withheld.'
    if($_.Exception.Message.StartsWith('DRENV: ')){$message=$_.Exception.Message.Substring(7)}
    @{ok=$false;prerequisite=$message} | ConvertTo-Json -Compress
} finally {if($null -ne $sourceLock){$sourceLock.Dispose()};if($null -ne $lock){$lock.Dispose()};if($ownsMutex){$operationMutex.ReleaseMutex()};if($null -ne $operationMutex){$operationMutex.Dispose()}}
