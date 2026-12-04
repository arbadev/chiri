
📊 [ACP] acp_status result:
[acp-status]
UNCOMPRESSED — 54.4K | 93 visible messages

Sorted by size

  m00001–m00135  (93 msgs, 54.4K (585/msg)) bash

  To fold one of the ranges above: compress({ content: "m00150–m00220 optional topic\n<summary markdown>" })
[/acp-status]

**What this change does:** Direct Claude now defaults to Haiku 5.5 at low effort, with Opus retained as an override. All five round-one reproductions are fixed, and the gate and measurement claims check out.

**Verdict: fix two new demo substitutions before shipping.** I reproduced both with a one-paragraph document and no history. The base commit abstains; the reviewed commit offers the broken text as an acceptable tracked edit.

| Action and input | Actual proposal | Smallest fix |
|---|---|---|
| **Improve:** “Please send comments in advance of the meeting.” | “Please comment beforehand of the meeting.” | At `src/adapters/outbound/suggestion/fake.ts:18`, match standalone “in advance,” not “in advance of.” Otherwise leave the text alone. |
| **Fix tone:** “Quit stalling and I will sign the form.” | “Please I will sign the form.” The condition for signing disappears. | At `src/adapters/outbound/suggestion/fake.ts:23`, restrict the rule to the tested imperative “Quit stalling and bring…”; abstain otherwise. |

Add one negative test per rule. Neither fix needs general language processing or another paid sample.