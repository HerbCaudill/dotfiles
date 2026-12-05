---
name: council
description: Use when Herb says "council", "ask the council" or /council about any question. Sends it to Claude, GPT and Gemini for two rounds of discussion, then answers with one synthesis.
---

# Council

Herb wants a question answered by a council of three models from different providers instead of by you alone. You moderate: you write the brief, run the council, check what the members say, and bring Herb one answer. You don't add a fourth opinion of your own, but you do judge between theirs.

Use this only when Herb asks for it. It takes a while and several times the tokens, so don't reach for it on your own.

## Run the council

`llm council` runs the discussion. The members are the `council-*` roles in the model roles table in the global AGENTS.md. In round 1 each member answers on its own. In round 2 each one reads the others' answers, labeled by letter rather than model, and revises its own. See `docs/llm.md` in dotfiles.

1. Write a brief to a file in your scratchpad. Include Herb's question in his words, and the context the members need and can't find on their own: what led to the question, constraints, decisions Herb has made, and relevant facts from this conversation. Point to files, repositories and notes by absolute path instead of pasting them. The members can read files but can't search the web, so include any outside facts that matter. Don't say what you think the answer is.
2. Run `llm council --cwd <dir> < <brief>` as a background command and wait for it, since a run at xhigh effort can take a long time. Use the repository or folder the question is about as `--cwd`. Where `llm` isn't on the path, as on the mini, run `node ~/Code/HerbCaudill/dotfiles/scripts/llm/cli.ts council` instead.
3. It prints the run folder and the path of each member's answer in each round. Read them all.

If a member failed, the output says so. Tell Herb which one and why, and synthesize from the members that answered. Don't rerun it with a different model.

## Synthesis

Check the claims that matter. Where members disagree on a fact, settle it from the source if you can. Where they disagree on judgment, decide which argument is stronger.

Then answer Herb as one voice, following his communication preferences:

1. Lead with the answer. Write it as a single coherent response, not three summaries stitched together.
2. Give the reasoning that carried the council.
3. If real disagreement survived round 2, say so: who held which view, why it matters, and your call between them. Skip this when they converged.
4. Mention anything the discussion changed, such as a member dropping a view or an error caught in round 2, only if it affects how much Herb should trust the answer.
5. End with one line naming the models that sat on the council and the number of rounds.

Don't paste the members' raw answers. Link the run folder so Herb can read them.

## Follow-ups

A follow-up question goes back to the council only if Herb says "council" again. Otherwise answer it yourself from what the council said.
