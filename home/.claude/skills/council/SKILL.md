---
name: council
description: Use when Herb says "council", "ask the council" or /council about any question. Sends it to Claude, GPT and Gemini for two rounds of discussion, then answers with one synthesis.
---

# Council

Herb wants a question answered by a council of three models from different providers instead of by you alone. You moderate: you brief the members, run two rounds, check what they say, and bring Herb one answer. You don't add a fourth opinion of your own, but you do judge between theirs.

Use this only when Herb asks for it. It takes a few minutes and three times the tokens, so don't reach for it on your own.

## Members

The members are the models of three roles in the model roles table in the global AGENTS.md: `default`, `author` and `writer`. Use each role's model and effort exactly as the table gives them. If Herb names other members for this question, use those.

The point is three providers. If the three roles don't cover three different providers, or a member can't run, tell Herb which one and ask whether to go ahead with the others. Don't substitute a model.

In T3 Code, resolve the models with `orchestrator_capabilities` and start each member with `delegate_task`, all three in parallel. Elsewhere, run each one with `llm run --role <role>`, which is read-only by default.

## Round 1: independent answers

Give each member the same brief:

- Herb's question, in his words.
- The context they need and can't find on their own: what led to the question, constraints, decisions Herb has made, and the relevant facts from this conversation. Point to files, repositories and notes by absolute path instead of pasting them.
- They work read-only. They may read files and search the web to inform their answer.
- Answer on their own, in under 600 words. Lead with the answer, give the reasoning that matters, state key assumptions, and say how confident they are and what would change their mind.

Don't tell them what you think the answer is.

## Round 2: response

When all three round-1 answers are in, start round 2 for each member as a new `delegate_task`, not a message to the old thread. Give each member the round-1 brief, their own answer, and the other two answers labeled "Member A" and "Member B", not by model, so no one defers to a name.

Ask each member to:

- Say what the others got right that they missed.
- Say where they think the others are wrong, and why.
- Give their revised answer, in under 600 words.

Tell them to change their view only when an argument or fact persuades them. Agreeing to agree is useless to Herb, and so is defending a position just because it was theirs.

## Synthesis

While you wait, check the claims that matter. Where members disagree on a fact, settle it from the source if you can. Where they disagree on judgment, decide which argument is stronger.

Then answer Herb as one voice, following his communication preferences:

1. Lead with the answer. Write it as a single coherent response, not three summaries stitched together.
2. Give the reasoning that carried the council.
3. If real disagreement survived round 2, say so: who held which view, why it matters, and your call between them. Skip this when they converged.
4. Mention anything the discussion changed, such as a member dropping a view or an error caught in round 2, only if it affects how much Herb should trust the answer.
5. End with one line naming the members, such as "Council: Claude Opus 5.5, GPT-6.2 Sol, Gemini 4 Neon, 2 rounds."

Don't paste the members' raw answers. Offer them if Herb wants to see them.

## Follow-ups

A follow-up question goes back to the council only if Herb says "council" again. Otherwise answer it yourself from what the council said.
