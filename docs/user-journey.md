# User journey

The whole flow of Chiri, in the order a writer meets it. Follow it with the app open: each step says what you do and what you then see. A step's identifier never changes and is never reused.

- **Demo mode.** With nothing configured, `npm run dev` runs on fixed editing rules instead of a model. With a provider and key configured, `SUGGESTION_PROVIDER=fake npm run dev` does the same. Open the **localhost** address it prints.
- **A fresh note for each stage.** Every stage starts from the untouched starter note, and its steps follow one another. A private window gives you a fresh note: close it and open a new one for the next stage.
- **A suggestion is saved only when you accept it.** A pending suggestion is never saved; only **Accept** writes it into your draft.
- **Two marks.** *(hard by hand)* marks a step demo mode will not show you on its own: it answers at once, with short reasons and no links, and a full or damaged browser store takes arranging. Read such a step and move on; the browser test that follows this journey arranges it. *(real model)* needs a provider row in `.env.local`, and that test does not walk it.

Ctrl/⌘ is Ctrl on Windows and Linux, ⌘ on a Mac. The seed-shelf paragraph is the one that starts “We are able to make use of the seed shelf”. “A number of” always means those words in that paragraph; the note's first lines only name them.

## 1. Open it

- **J1.1** Open the page. The header shows the **Chiri** mark, the title “A shelf for spare seeds”, the badge “Demo mode”, “Saved” and **Theme**.
- **J1.2** Read the sheet. The starter note has that title, then two sentences on how to ask: select “A number of” below and choose **Ask AI**, then **Improve**, or press Ctrl/⌘ K in any paragraph and type `/` for the commands. Then come the seed-shelf paragraph and a list of two items.

## 2. Write

- **J2.1** Click at the end of the last list item, then type a space and “Thanks.” The header says “Saving…” and then “Saved”.
- **J2.2** Reload the page. Your words are still there: the draft lives in this browser.
- **J2.3** Replace the title with “Seed notes”, then delete it. The header title follows the heading at the top of the note as you type, and reads “Untitled document” once the note no longer starts with one.
- **J2.4** Click at the end of the list and press Enter twice. On that empty line type `# `, `- `, `1. ` or `> ` before your words, or three backticks and Enter. The line turns into a heading, a list, a numbered list, a quote or a code block; Enter twice leaves a list or a quote, and Ctrl/⌘ Enter leaves a code block. `**bold**`, `*italic*` and `` `code` `` format the words they wrap. The header still reads “Untitled document”: only a heading at the very top titles the note.

## 3. Ask

- **J3.1** Select “A number of” in the seed-shelf paragraph. A small **Ask AI** button appears on the paper in the right margin, level with the selected line and clear of your text. In a window too narrow for that, it sits above the selection, or below it if the masthead is in the way. The shortcut “Ctrl/⌘ K” is printed beside the label when it fits there, except on a touch phone. The tooltip says “Suggest an edit to this passage, focused on your selection” and includes the shortcut. With the cursor inside text and nothing selected, there is no button.
- **J3.2** Choose **Ask AI**. A bar opens under the paragraph, with the cursor in a field that reads “What to change? / for commands”, an **Ask** button, greyed out until you type, the quick actions **Improve**, **Shorten** and **Tone**, and **Cancel**. The paragraph is tinted; your words carry a solid underline.
- **J3.3** Choose **Cancel** or press Esc. The bar closes, nothing has changed and your selection is still there.
- **J3.4** *(hard by hand)* Choose **Ask AI** again, type “Improve” and press Enter. While the co-author works, focus stays on the bar, which says “Working on it…” and offers **Cancel**. Pressing or holding Enter on the bar itself does not add lines to the draft.
- **J3.5** *(hard by hand)* Press Esc while it works. The request stops, the bar closes and nothing has changed.
- **J3.6** Click in the seed-shelf paragraph without selecting, then press Ctrl/⌘ K. The same bar opens and the whole paragraph is the passage. Press Esc and do the same in the list, then in a quote you type below it (Enter twice at the end of the list, then `> `): the whole list, and the whole quote, is the passage. Press Esc.
- **J3.7** Press Enter at the end of the seed-shelf paragraph and, on that empty line, Ctrl/⌘ K. The field reads “What to write? / for commands” with just **Ask** and **Cancel**. Press Esc: the cursor is back on the line. Type `# ` to turn it into an empty heading and try again. No bar opens; the header says “Nothing to edit here. Put the cursor in some text, or select a few words.” until you type or move the cursor. Type `x` in the heading.
- **J3.8** Press Enter for an empty paragraph, press Ctrl/⌘ K and type `Label the seed jars`. Press Enter: the whole proposed line, “Demo: Label the seed jars”, is marked as inserted. The reason says “Demo mode wrote a placeholder from your idea.” Press Esc to reject it. Nothing was saved, and the cursor is back on the empty line.
- **J3.9** Ask for the same idea again. Your cursor is already in the refinement field. Type `as a list` and press Enter: the line becomes a proposed bullet. Choose **Accept** to add it. Press Ctrl/⌘ Z once: the whole bullet goes and the empty line is back.
- **J3.10** On that empty line, ask for `noop` to try a demo request that makes no change. Your idea stays in the field labelled “Rephrase your request”. Replace it with `Label the jars`, choose **Try again**, then **Reject** the proposed line. The draft is unchanged.
- **J3.11** Let the cursor rest on that empty line. The same **Ask AI** appears beside it, outlined. Press Tab once, then Enter. Focus moves into “What to write? / for commands” Press Esc to return to the empty line.
- **J3.12** On that empty line, type `/`. No slash appears in your note: the bar opens with `/` in its field and a list a screen reader calls “Commands”. Under “Write” it offers **Continue**, **Summary** and **Outline**, and in demo mode each says “Needs an API key”. Type `zz`: the list says “No command is called /zz. Enter sends your words as they are.” Press Esc: the bar closes with nothing typed, and the next letter you type lands on the line. Delete it.
- **J3.13** Type `/` twice on that line. The list closes and the line holds one slash. Delete it.
- **J3.14** Select “A number of” and type `/`. Your words stay selected, and the list offers the commands for text: under “Edit”, **Improve**, **Shorten**, **Proofread** and **Expand**; under “Tone”, the four tones; under “Shape and language”, **Bullets** and **Translate**. **Improve** is marked; the arrow keys move the mark. Type `sh`: only **Shorten** is left. Press Enter: the suggestion arrives as from the **Shorten** button, with “in small paper bags” struck through. In the Refine field type `/for`, press Tab to complete it, type `keep it short` after it and press Enter: “left” becomes “contributed”. Press Esc to reject it.
- **J3.15** Select “A number of” again, choose **Ask AI**, then **Tone**. It lists **Formal**, **Friendly**, **Confident** and **Plain**, each with a line on what it does; in demo mode all but **Formal** say “Needs an API key”. Choose **Formal**: “left” becomes “contributed”, and the reason is “Demo mode: used more formal wording.” Press Esc to reject it.

## 4. Read the change

- **J4.1** Select “A number of”, choose **Ask AI**, then **Improve**. The suggestion arrives in place: “A number of” struck through on clay, then “Several” underlined on green. The bar gives the reason, “Demo mode: tightened the wording.”, a field that reads “Refine: shorter, more formal…”, **Accept** with the hint “Ctrl/⌘ Enter” and **Reject** with the hint “Esc”. The keyboard is already in the Refine field.
- **J4.2** Read the rest of the paragraph. It is untouched: your selection kept the edit to its own sentence.
- **J4.3** Choose **Reject**, click in the paragraph without selecting, press Ctrl/⌘ K and choose **Improve**. Now the whole paragraph is edited: “are able to make use of” becomes “can use”, and “in order” goes.
- **J4.4** Look at the header while the suggestion waits. It still says “Saved”: the saved draft is your text without the suggestion.
- **J4.5** *(hard by hand)* Ask again and get a long reason. It takes a full line above **Accept** and **Reject**; a short reason sits beside them.

## 5. Decide

- **J5.1** Select “A number of” and ask for **Improve**, as in J4.1. Without clicking, type “shorter” and press Enter. A new suggestion replaces the first on the same passage: “in small paper bags” is struck through as well, and the reason is “Demo mode: trimmed a closing phrase.”
- **J5.2** Refine again with “more formal”. Now “left” becomes “contributed”, and the reason is “Demo mode: used more formal wording.” Refine as often as you like; nothing is saved meanwhile.
- **J5.3** Choose **Accept**. The new words are in your text as one edit, the marks and the bar are gone, and the header says “Saved”.
- **J5.4** Press Ctrl/⌘ Z once. All the old words are back, and “A number of” is selected again. Ctrl/⌘ Shift Z redoes that one edit. Undo once more before the next step.
- **J5.5** Select “A number of” and ask for **Improve** once more, then choose **Reject**. The marks and the bar go, nothing was saved, and your selection is still there to ask again.
- **J5.6** *(hard by hand)* Ask for **Improve** again, refine with “shorter” and press Esc while the co-author works. The request stops and the suggestion you had comes back, ready to accept. The keyboard is back in the text, with a caret instead of the old Ask selection. If the suggestion was already out of date when you sent the refinement, it was a regeneration: Esc while it works, or Dismiss after a failure, closes the bar instead.
- **J5.7** Select “A number of”, ask for **Improve** once more, then type “Improve” in the Refine field and press Enter. There is nothing more to tighten, so the bar says “No further change. Your earlier suggestion is still here.” The first suggestion stays on the text. Choose **Back to suggestion**, or press Esc: it is ready to accept again, and Tab goes straight back to Refine.

## 6. Keep writing

- **J6.1** Click in the seed-shelf paragraph, press Ctrl/⌘ K and choose **Improve**. While the suggestion waits, click at the end of the list and type: the suggestion stays as it is, ready to accept, and your typing is saved as usual. Then type a word at the start of the seed-shelf paragraph itself. Now the suggestion is out of date: its marks fade to dashed lines, the bar says “This passage changed since the suggestion was made.”, **Accept** is greyed out, and the Refine field stays beside **Regenerate** and **Dismiss**. You can keep typing an instruction there without losing the words you started.
- **J6.2** Choose **Regenerate**. The co-author asks again on the text as it now is; the fresh suggestion's marks are solid again, and **Accept** is back.
- **J6.3** Type in the seed-shelf paragraph again, then choose **Dismiss**. The suggestion closes and everything you typed stays.
- **J6.4** *(hard by hand)* Ask for **Improve** on the seed-shelf paragraph again, and type in it while the co-author is still working. The suggestion arrives already out of date, with the same bar. A screen reader gets the passage-changed notice, not a ready-to-accept announcement.
- **J6.5** Ask for **Improve** on the seed-shelf paragraph once more, then select that whole paragraph and delete it. The suggestion closes, and a line above the text says “The text this suggestion was for is gone.” until you type again.

## 7. When it cannot help

Each answer below leaves your text alone and keeps your instruction in the field, so you can change it and press Enter to ask again. **Dismiss** or Esc closes the bar; after a refinement that fails, **Back to suggestion** or Esc first brings the earlier suggestion back, as J7.9 shows. Close the bar after each step. Demo mode never really fails, so the `fail:` instructions make it show each message; to send one, press Ctrl/⌘ K, type it and press Enter.

- **J7.1** Click in the list, press Ctrl/⌘ K and choose **Improve**. The bar says “No change suggested.”, gives the reason “Demo mode has no suggestion for this text; an API key enables real suggestions.”, and offers **Try again** and **Dismiss**.
- **J7.2** Select only the “of” after “A number”, choose **Ask AI**, then **Improve**. “No change suggested.” again, because “That text appears more than once here. Select a few more words.”
- **J7.3** Click in the seed-shelf paragraph without selecting and send `noop`; then change it to “Improve” in the field and press Enter. First “No change suggested.”; then a suggestion for the same passage.
- **J7.4** Send `fail:GeneratorUnavailable`. “Couldn't reach the model. Try again.”; **Try again** sends the same instruction once more.
- **J7.5** Send `fail:GeneratorRateLimited`. “The model is busy. Try again in a moment.”, with **Try again**.
- **J7.6** Send `fail:GeneratorRefused`. “The model declined this request. Try a different instruction.” Edit the field before choosing **Try again**.
- **J7.7** Send `fail:InvalidGeneratorOutput`. “The suggestion came back unreadable. Try again.”, with **Try again**.
- **J7.8** Send `fail:GeneratorMisconfigured`. “Suggestions aren't working with this setup. Check the provider name, the key, the model and the provider credit in .env.local, then restart.” There is no **Try again**: the setup has to change first.
- **J7.9** Click in the seed-shelf paragraph, press Ctrl/⌘ K and choose **Improve**; then type `fail:GeneratorUnavailable` in the Refine field and press Enter. The bar says “Couldn't reach the model. Try again.” and the first suggestion stays on the text. **Back to suggestion** puts that suggestion back, ready to accept, and returns the keyboard to the text; **Reject** then closes the bar.
- **J7.10** Click at the end of the list, press Enter twice and paste up to the first 80,000 characters of `SPEC.md` there. Select everything, more than 20,000 characters, and ask. “That selection can't be sent. Try a smaller one.”, with no **Try again**. Ask on the seed-shelf paragraph alone and it goes through.
- **J7.11** Select everything and paste the same `SPEC.md` excerpt three times over, more than 100,000 characters in all. Ask anywhere. “This document is too long for suggestions. The limit is 100,000 characters.”, with no **Try again**.
- **J7.12** Return to the starter note. Paste a 547-character instruction into Ask and press Enter. All the words stay in the field, nothing is sent, and it says “47 characters over the 500-character limit.” Shorten or replace the instruction and the message goes; now Enter sends it. Try the same in Refine.

The alert uses “{excess} over the 500-character limit.” with the number of characters to remove, not a running counter.

## 8. Markdown in and out

This stage uses a sample. Copy it as plain text, for example with the copy button GitHub shows on the block:

````markdown
# Field notes

Bring **two** bottles and [a map](https://example.org/map).

- Paper
- Pencil

1. Walk
2. Rest

> Watch the sky in order to plan.

```ts
const n = 2
```
````

- **J8.1** Select everything and paste the sample. It becomes a heading, bold words, a link, lists, a quote and a code block, and is saved as the same Markdown.
- **J8.2** Delete everything, then copy the sample from this file open in a code editor (VS Code) and paste it. The coloured source becomes the same blocks.
- **J8.3** Double-click a word and copy. You get just that word; a bold one comes with its marks, as `**two**`.
- **J8.4** Select the whole heading, or everything, and copy. You get Markdown: the heading as `# Field notes`, the document exactly as it is saved.
- **J8.5** Select the line inside the code block and copy. You get the code alone, without its fences.
- **J8.6** At the end of the first paragraph type a space, “www.example.org” and another space, then paste “https://example.org/trail”. Each becomes a link; an address pasted over selected words links those words instead. A click on a link in your text only places the cursor.
- **J8.7** *(hard by hand)* Get a suggestion that adds a link and click the link. Nothing opens while the suggestion waits; after **Accept** it is an ordinary link in your text, saved with its address.

## 9. Saving and tabs

- **J9.1** Ask for **Improve** on the seed-shelf paragraph, then reload while the suggestion waits. Your text is as it was saved and the suggestion is gone: it was never saved.
- **J9.2** *(hard by hand)* Type a space and “Kept.” at the end of the list and reload at once, while the header still says “Saving…”. Your last words are still there.
- **J9.3** Open the page in a second tab, type in the first tab, then in the second. Both sets of words are saved, each once. Ctrl/⌘ K still opens **Ask AI**. Dismiss it and reload: there is no warning about unsaved text. A newly opened tab has the same merged note.
- **J9.4** Open the app where the browser cannot store: stop `npm run dev` (Ctrl C), run a production build in demo mode with `npm run build && SUGGESTION_PROVIDER=fake npm start` and open its network address, or open the app with site data blocked. The header says “Can't save in this browser. Copy your text before leaving.”; writing and suggestions work, and last until you reload or close the tab, which the browser asks you to confirm.
- **J9.5** *(hard by hand)* Keep writing after the browser's storage fills up. The header shows that same sentence, your words stay on screen to copy, and **Ask AI** is no longer offered.
- **J9.6** *(hard by hand)* Open the page when the stored draft cannot be read. The sheet says “The previous draft was unreadable. A backup was kept and a new draft opened.” above the starter note.
- **J9.7** *(hard by hand)* In a new tab, ask for **Improve** on the seed-shelf paragraph, then keep writing after the browser's storage fills up. The suggestion stays: **Accept** and the Refine field are greyed out, and the bar says “Saving is blocked; see the notice at the top.” Once the browser can save again and you type, they come back and **Accept** works.
- **J9.8** Undo the last change, ask for **Improve** again, and leave the proposal open. Open the note in another tab and save one sentence there. Without typing in the first tab, press Ctrl/⌘ Enter. The change appears after it is saved, along with the other tab's sentence. Ctrl/⌘ Z reverses the accepted change alone. A genuine save refusal leaves the proposal open; typing or rejecting while its save waits is not undone by the answer.
- **J9.9** *(hard by hand)* Ask again and try **Accept** when a newer saved version can't be merged and you have no unsaved text. The proposal stays open and the notice says “A newer version was saved. Open this address in a new tab to see it.” Open the address in a fresh tab to read the saved sentence. **Reject** still works in the first tab.

## 10. Keys, long passages and small screens

- **J10.1** Use only the keyboard: Tab enters the text, Ctrl/⌘ A selects it all, Ctrl/⌘ K opens the bar, “Improve” and Enter send, and focus stays with the bar, moving to Refine when the reply arrives. Shift+Tab returns to a caret in the text; Tab returns to Refine. Esc backs out of whatever is open: it cancels, rejects or dismisses.
- **J10.2** With a screen reader on, select the text again with Ctrl/⌘ A and send “Improve”. The writing area is named “Document text”, and the arriving suggestion is announced: “Suggestion ready: Demo mode: tightened the wording.” Its reason and controls are a group named “Suggestion”.
- **J10.3** Click the header, so the cursor leaves the text, and press Ctrl/⌘ K, then Ctrl/⌘ Enter. The keys work from the page: the first moves to the open bar, the second accepts. It takes a fresh press after the suggestion arrives; holding the key while waiting does not accept it.
- **J10.4** Narrow the window to a phone's width, click in the seed-shelf paragraph, press Ctrl/⌘ K and choose **Tone**, then **Formal**. The title drops to a second header line, the bar docks to the bottom edge, and the passage with its changes stays in view above it.
- **J10.5** Press Esc and widen the window again. Copy the seed-shelf paragraph and paste it at its end until the paragraph is taller than the window, a dozen times or so; then press Ctrl/⌘ K and choose **Shorten**. The bar stays at the foot of the window with the first change in view, and settles under the passage when you scroll to its end. From Refine, Shift+Tab returns to a caret with a small gap on either side, between the header and the bar. The gap above the bar stays if the next key makes the suggestion out of date and the bar grows. Returning from Documents also brings the caret into view.
- **J10.6** With **Theme** on **System**, as it starts, switch your system between light and dark. The page follows.
- **J10.7** Open **Theme** in the header. It lists **System**, **Paper**, **Slate**, **Newsprint** and **Lamplight**, with **System** chosen. Choose **Lamplight**: at once the page and the waiting suggestion take a deep blue desk and an amber pen. Reload, and the page opens that way. Reopen the list and press ↑ without waiting: the arrow moves from the checked look. The arrow keys try each look in turn, and plain Enter or Esc closes the list. Choose **System** to follow your system again.
- **J10.8** *(hard by hand)* Ask for **Shorten** on that long paragraph again and, while the co-author works, type at the end of the list. When the suggestion arrives the page and caret stay where you are typing. **Show change** sits beside **Accept** and **Reject** when that row is in view. It brings the first change into view and then goes. Edit the end of that same paragraph: the bar keeps its Refine field and changes the decisions to **Regenerate** and **Dismiss**, without offering to show the change a second time. Dismiss and ask near the top, then write at the end again. When the decisions are out of sight above you, **Show change** floats at the foot of the window. Use it and press Tab right away. While the page is gliding the reveal can wait briefly. After the page and focus settle, the first changed line is readable below the header before the button goes.
- **J10.9** Press Esc, click at the start of the instructions and select a few words with Shift and the arrow keys, then press Tab. The focus goes straight to **Ask AI**, and Enter opens the bar.

## 11. A real model

- **J11.1** *(real model)* Put one provider row from the [README](../README.md#run-it) in `.env.local` and restart. The badge reads “Claude” or “OpenRouter”.
- **J11.2** *(real model)* Mistype the provider's name and restart. The badge reads “Not set up”, and asking gives the setup message of J7.8.
- **J11.3** *(real model)* Walk stages 3 to 6 again. The steps are the same; the reason is the model's own sentence, and a suggestion takes several seconds: long enough to read “Working on it…” and to cancel.
- **J11.4** With several models offered, open the model's name beside its chevron in the header. The list is called “Model”; “Claude Haiku 5.5”, if offered, says “Passed nearly all our test edits”. From the keyboard, open the list with Enter and press ↓ right away, then Enter again to keep the next choice and close the list. Ask to improve the seed-shelf paragraph: the model signs the suggestion in smaller ink. Edit that paragraph; the name stays with the out-of-date notice. A screen reader hears the name with each line. The walk offers two models on the demo provider so this step needs no key.

The button's description is “Choose a model for your next suggestion.” On a phone the name can shorten in the header, but not in the list. A change is announced once: “{model} for your next suggestion.” A model offered without a display name is numbered “Model {number}”. The other notes from the README's trial, when those models are offered, are “Low cost in our tests”, “Quick in our tests”, “Slower in our tests”, “Cost more in our tests” and “Struggled on our test edits”; unmeasured models carry no note.

## 12. Documents by address

Each document has an address of its own. In browser mode the address invites another writer to the same document. Each browser keeps its own saved copy.

- **J12.1** Open the page. The address now ends in “/d/” and the note's own identifier, and the browser's tab reads “A shelf for spare seeds - Chiri”. Reload: the same note opens at the same address. Open the page's plain address in a second tab: it opens this note too, the one this browser had open last. Close that tab.
- **J12.2** Change the last character of the address and open it. If it is still a valid address, the sheet and header say “Waiting for the document. You can edit when a writer with a copy opens it.” The tab has the same title and nothing has been created. There is no document to edit, so Ctrl/⌘ K is the browser's again.
- **J12.3** Choose **New document**. An empty sheet opens at an address of its own, with the cursor in it; the header reads “Untitled document” and the tab “Untitled document - Chiri”. Type `# Seed swap`, press Enter and type “We utilize very clear words.”: the header and the tab follow the heading: “Seed swap” and “Seed swap - Chiri”.
- **J12.4** Press Ctrl/⌘ K on that line and choose **Improve**, then press the browser's Back button. The sheet with no document comes back, and a screen reader hears “Saved “Seed swap”.”, “Closed the suggestion in “Seed swap”.” and the waiting notice. Press Forward: the note is back as it was saved, with no suggestion (it was never saved) and the cursor where you left it, and a screen reader hears “Opened “Seed swap”.”
- **J12.5** Open this address in a second tab, type “Bring envelopes.” at the end of the line there, then disconnect the first tab from the relay and make its browser storage refuse writes. Type a word there. The first tab says “Can't save in this browser. Copy your text before leaving.” An ordinary save by the other tab would not block yours. Press Back: the note stays on screen and the header asks “This draft has edits that are not saved.”, with **Stay** and **Leave without saving**. **Stay** has focus. Try Ctrl/⌘ K, Ctrl/⌘ Enter and Ctrl/⌘ O: nothing happens. Tab and Shift+Tab cycle through the two answers. Enter or Space on **Stay** keeps the draft. Press Esc instead: you stay, and the address is the note's again.
- **J12.6** Press Back again and choose **Leave without saving**. The waiting sheet comes back, and a screen reader hears “Left “Seed swap” without saving.” Only the word you chose not to save is dropped.
- **J12.7** Choose the **Chiri** mark. It opens the document this browser had open last, “Seed swap” as it was last saved, without the word you discarded, ending in “Bring envelopes.”, at its own address. From a missing address, holding Enter on the mark also returns there without adding a blank line. Close the second tab.
- **J12.8** Block this site's data in the browser's settings and open the note's address in a new tab. The sheet says “Can't read documents in this browser.”: the page cannot tell whether a document is there. Allow the site's data again.

## 13. Finding and making documents

The title in the header is also the way to every other document this browser keeps: it opens a slip that finds one, or names a new one.

- **J13.1** Look at the header: the title has a small chevron, and a screen reader calls it “Document, A shelf for spare seeds”. Click at the end of the seed-shelf paragraph and press Ctrl/⌘ O. A slip named “Documents” opens under the title with the cursor in its field, “Find a document, or name a new one”, beside the hint “Ctrl/⌘ O”. It names the note as “This document”, says “No other documents yet.” and offers **New document**, marked.
- **J13.2** Press Enter. Holding the key does not type into the new document. A blank sheet opens at an address of its own with the cursor on a dashed title line, and the header and the tab read “Untitled document”. Type “Seed swap”, press Enter and type “We utilize very clear words.”: the line you typed first is the title, “Seed swap”.
- **J13.3** Press Ctrl/⌘ O. The slip lists “A shelf for spare seeds”, the note you came from, marked and saved “Just now”, in a list a screen reader calls “Other documents”. Press Enter: the note opens with the cursor where you left it, and a screen reader hears “Saved “Seed swap”.” and “Opened “A shelf for spare seeds”.”
- **J13.4** Press Ctrl/⌘ O and type “SWAP”: capitals make no difference, nor do accents, and only “Seed swap” is listed, marked. Press Esc: the slip closes, nothing else has changed, and the cursor is back where it was.
- **J13.5** Press Ctrl/⌘ O and type “Letter to the council”. The slip says “No document has that name.” and offers “New document “Letter to the council””, not marked, with the hint “↓ Enter”. Press Enter: nothing happens. Press ↓ and Enter: a sheet opens with that title and the cursor on the empty line below it.
- **J13.6** Press Ctrl/⌘ O, ↑ and Enter: **New document** opens a blank sheet. Press Ctrl/⌘ O and Enter to go back to “Letter to the council”, then Ctrl/⌘ O, ↑ and Enter again: the same blank sheet opens at the same address. A document with nothing in it is never listed, and there is only ever one.
- **J13.7** Go back to “Seed swap” and delete its title, then open “A shelf for spare seeds” from the slip and press Ctrl/⌘ O. The note you left is listed as “Untitled document” followed by its own first words, “We utilize very clear words.”, and typing “clear words” finds it. Press Esc.
- **J13.8** Ask for **Improve** on the seed-shelf paragraph, then press Ctrl/⌘ O. The slip says “Leaving drops the suggestion. The text stays as it is.” Hold Ctrl/⌘ Enter in the slip, release the modifier and press Esc: the slip closes and the suggestion still waits. Holding Enter does not type into the text. Press Esc again: the suggestion is rejected.
- **J13.9** On a phone, tap the title. The slip docks to the bottom edge over the page with nothing marked, and its field waits for a tap, so the keyboard stays down. Tap the page above it to close it. From the text, tap the title again. Hold Enter to move to the find field and press Esc: the text regains focus without a new paragraph.
- **J13.10** *(hard by hand)* A document last saved yesterday is listed as saved “Yesterday”, and one saved before this browser kept save times as “Earlier”. At a valid address in a browser that keeps no copy, the sheet says “Waiting for the document. You can edit when a writer with a copy opens it.” and the slip says “No documents yet.” When the list is slow to come, the slip shows three still rows after a moment and tells a screen reader “Loading documents”; when they cannot be read, it says “Can't read documents in this browser.” and still offers **New document**.

## 14. Writing together

In browser mode a note's address lets another browser write in it with you, at the same time. The header always shows who is here: your own entry first, then a pen in each other writer's colour beside their name. A writer who has set no name is shown as “Guest”. You can set your own name in this browser; that changes what other writers see, not the document.

- **J14.1** Open the page. Apart from “Saved”, the header shows your own entry under the Chiri mark: a pen in your colour and “You as Guest”, then **Add your name** (**Add name** on a phone), and beside it “Just you so far.” Next to **Copy link** it says “Anyone with this link can edit this document.” On a phone **Copy link** has its own row below the title and writers. Use it: the app says “Link copied.” without opening Documents. If the browser refuses clipboard access, the app says “Couldn't copy the link. Copy it from the address bar.” Then choose your own entry. The first key you press goes into **Your name**, and the slip says “Everyone here sees it. This browser keeps it.” Enter Ana and choose **Set name**: your entry now reads “You as Ana”.
- **J14.2** Open the copied address in a private window, which keeps no copy. The same note opens there. This window now shows the other writer as a pen in their own colour and “Guest”, and the private window shows “You as Guest” and “Ana”; nothing has to be opened to see either. The invitation steps aside while both are here. If **Copy link** had focus, it goes to your own entry. A screen reader hears “Guest joined. Editing with Guest.” once here, and “Editing with Ana.” in the private window.
- **J14.3** In the private window, click at the start of the seed-shelf paragraph and select a few words with Shift and the arrow keys. In this window those words take a light tint with a fine line under them, a thin caret in the same colour stands where the other writer is, and a small flag reading “Guest” touches the top of their caret, on a phone too. Type there: the flag follows without sliding or blinking. Pause for 1.6 seconds: only the line remains. Point at it to read the name again.
- **J14.4** In this window, select everything with Ctrl/⌘ A and copy. What you copy holds the words only, without the other writer's name, and a screen reader reading the text does not meet it either. In the private window choose your own entry, enter Mina in **Your name** and choose **Set name**. Its entry reads “You as Mina”, this window shows “Mina” in place of “Guest”, and a screen reader hears “Guest is now Mina. Editing with Mina.” once. Choose their mark, “Go to Mina”: the other pen is in view and your own selection is still in place. Your own entry now offers **Change your name**. If the other writer is not in the text, their mark says “Mina — no caret in the text” and goes nowhere.
- **J14.5** Close the private window. The header says “Just you so far.” again with the invitation, the caret and the tint go, and a screen reader hears “Mina left. Just you so far.” once.
- **J14.6** Stop `npm run dev` (Ctrl C). The header says “Reconnecting. Keep writing. We'll try to send your saved edits.” and shows nobody as here, and after five seconds, more visibly, “Offline. Keep writing. We'll try to send your saved edits when you reconnect.” Type a few words: they stay, and the save state still says “Saved” on its own. Start `npm run dev` again: the header says “Just you so far.” once more.

## Limits on this journey

A malformed address still says “There is no document at this address.” and “Documents are kept in the browser that wrote them.”; its short title is “Not found”. The six inks, “Blue”, “Green”, “Plum”, “Ochre”, “Teal” and “Rose”, are only how this browser remembers your colour: nobody is shown their names. Guests and equal names carry a number, as in “Guest (2)”; colours may repeat after six. When more writers are here than the line has room for, the rest are one control, “+2” for two, which opens **Writers here**, the full list, with the same “Go to Mina”. A hidden or covered window stays in the others' headers while its browser holds at most four Chiri pages; with more, a hidden page gives its connection up and returns when shown, and where the browser has no Web Locks (plain HTTP at a network address) it always does. A hidden page whose connection drops waits to be shown before it retries. If a different history already exists: “You can edit the shared copy. Your copy was kept as a backup.” When two histories cannot merge, the save warning is “Another tab saved a newer version. Copy your edits before closing this tab.”

Beside a backup notice, **Copy my previous draft** copies that draft’s words. If the clipboard is blocked, the same words appear selected in a read-only field. When a save is refused, keep the editor open: it retries without another keystroke, or choose **Retry save** to try now. A note kept only in memory appears in Documents as **Not saved** until the page closes.

This walk uses browser storage. With [Docker Compose](../README.md#run-with-docker), **Copy link** says “Anyone who can reach this server can open and edit every document here.” Open the same document address in a second profile: it reads the same saved text. Both profiles can type together and see each other’s edits without reloading. While a shared Accept waits for the server, its bar says “Saving this change. You can keep writing outside the passage. Once it’s saved, use Undo to take it back.” A missing address says “This document isn't stored on this server.” If storage cannot be reached the sheet or list says “Can't read documents from this server.” A refused save says “Can't save to this server. Copy your text before leaving.” If the server can't reopen the document, a draft still in that tab appears read-only: “This tab has unsaved text. Copy it before closing.” A delayed response for an address you left can't change which document `/` reopens. When creating fails, the document stays on screen with “Couldn't create the document on this server. Try again.”

The limits you can meet along the way (one writer, the demo's fixed rules, Markdown that stays plain text) are listed once, in the README: [Trade-offs and what I left out on purpose](../README.md#trade-offs-and-what-i-left-out-on-purpose).

## How this journey is kept true

`e2e/user-journey.spec.ts` walks every step above, except the *(real model)* ones, in a browser on the demo provider: one test per stage and one named step per identifier, so a failure names the step that broke. It asserts the words quoted here, the demo's own sentences among them. `tests/docs/user-journey.test.ts` fails when a step is here but not in the walk, or the reverse, when a step goes missing without its identifier being retired (unless it was the last of its stage), and when a label or message of the interface is not quoted here word for word.

A change that alters a step changes this document and its test in the same commit. A step is never deleted silently.

Retired identifiers: none.

| Stage | Test in `e2e/user-journey.spec.ts` | Covered in more depth by |
| --- | --- | --- |
| 1 Open it | Stage 1: open it | `e2e/smoke.spec.ts`, `e2e/editor-polish.spec.ts` |
| 2 Write | Stage 2: write | `e2e/save-states.spec.ts`, `e2e/markdown-fidelity.spec.ts`, `tests/adapters/editor/round-trip.test.ts` |
| 3 Ask | Stage 3: ask | `e2e/editor-polish.spec.ts`, `e2e/selection-focus.spec.ts`, `e2e/suggestion-flow.spec.ts` |
| 4 Read the change | Stage 4: read the change | `e2e/suggestion-flow.spec.ts`, `e2e/selection-focus.spec.ts`, `e2e/editor-polish.spec.ts` |
| 5 Decide | Stage 5: decide | `e2e/first-run.spec.ts`, `e2e/core-flow.spec.ts`, `e2e/suggestion-flow.spec.ts` |
| 6 Keep writing | Stage 6: keep writing | `e2e/stale-passage.spec.ts`, `e2e/core-flow.spec.ts`, `e2e/suggestion-flow.spec.ts`, `e2e/engineering-hardening.spec.ts` |
| 7 When it cannot help | Stage 7: when it cannot help | `e2e/suggestion-flow.spec.ts`, `e2e/core-flow.spec.ts`, `e2e/save-states.spec.ts`, `e2e/selection-focus.spec.ts` |
| 8 Markdown in and out | Stage 8: Markdown in and out | `e2e/markdown-io.spec.ts`, `e2e/markdown-fidelity.spec.ts`, `e2e/editor-polish.spec.ts` |
| 9 Saving and tabs | Stage 9: saving and tabs | `e2e/save-states.spec.ts`, `e2e/engineering-hardening.spec.ts`, `e2e/core-flow.spec.ts` |
| 10 Keys, long passages and small screens | Stage 10: keys, long passages and small screens | `e2e/accessibility.spec.ts`, `e2e/editor-polish.spec.ts`, `e2e/selection-focus.spec.ts`, `e2e/themes.spec.ts` |
| 11 A real model | Stage 11: choose a model | `e2e/models.spec.ts`, `tests/adapters/http/provider-switch.test.ts`, `docs/live-checks.md` |
| 12 Documents by address | Stage 12: documents by address | `e2e/documents.spec.ts`, `tests/adapters/editor/addresses.test.ts` |
| 13 Finding and making documents | Stage 13: finding and making documents | `e2e/document-menu.spec.ts`, `tests/adapters/editor/documents.test.ts`, `tests/domain/opening.test.ts` |
| 14 Writing together | Stage 14: writing together | `e2e/presence.spec.ts`, `e2e/presence-lifetime.spec.ts`, `e2e/collaboration.spec.ts`, `tests/design/writers.test.ts`, `tests/design/writer-marks.test.ts`, `tests/design/writer-names.test.ts` |
