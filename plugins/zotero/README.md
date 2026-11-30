<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../docs/assets/naulon-lockup-dark.png">
  <img src="../../docs/assets/naulon-lockup-light.png" alt="naulon" height="64">
</picture>

</div>

# naulon for Zotero

Pin the passage of a paper you cite, write the sentence you cite it for, and check that the paper
says it. The check reads the paragraphs that hold your passage and grades your sentence against
them: Supports, Partly supports, Does not support, Contradicts, or no grade with the reason.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/item-pane-dark.png">
  <img src="docs/item-pane-light.png" width="316" alt="The naulon section of a paper in Zotero: two pinned passages, each with the sentence it is cited for, graded Supports, with the paper's own words under the grade">
</picture>

Works with Zotero 8, 9 and 10.

## Install

1. Download `naulon-zotero.xpi` from the [latest release](https://github.com/naulonapp/naulon/releases/latest).
2. In Zotero, open Tools > Plugins and drag the file onto the window.

Zotero checks for new versions of the plugin itself.

## Use it

1. Open a paper's PDF in Zotero. The PDF must be filed under the paper's item, and the item needs a
   DOI, an arXiv ID, a PubMed ID or a PMC ID (in its DOI field, its URL, or its Extra field as
   `arXiv: 1706.03762`).
2. Select the passage you cite and choose **Pin for naulon**. The plugin keeps it as a note under
   the item, with its page and its SHA-256.
3. In the item's **naulon** section, write the sentence you cite the passage for and choose
   **Check**.
4. To keep a record, choose **Seal as lockfile**. naulon makes a private Manuscripts draft from the
   item's pinned sentences and seals it, keeping each sentence's grade. The section links to it.

The first time, choose **Connect to naulon**. Your browser opens naulon's sign-in and returns to
Zotero when you allow it. The connection is kept in Zotero's password store.

## What it costs

A check spends one research credit from your naulon account. Checking a sentence you already checked
costs nothing, and sealing never charges for a sentence you already paid for. Because a check spends
credits, naulon asks you to allow it for this app once: open **Connected apps** in naulon (Zotero's
Settings > naulon has a button for it), find "naulon for Zotero", and allow checks. You can remove
Zotero's access from the same page.

## What leaves your computer

Only what you check or seal: the sentence, the pinned passage and the paper's identifier, and for a
seal, the item's title, first author, venue and year. Your library, your other notes and your PDFs
stay in Zotero.

## Notes it writes

Each pin is a child note headed "Pinned for naulon". The plugin reads back only the block that
starts with `naulon-pin v1`, and only while the passage's words still match their hash, so editing
the rest of the note is safe. The note syncs like any other note. Removing a pin moves its note to
the trash.

## Develop

```sh
node --test plugins/zotero/test/*.test.mjs    # the plugin's own tests
node scripts/zotero-xpi.mjs --tag v0.0.0 --out _release   # build the .xpi
```

To load the source into Zotero without building, create a file named `zotero@naulon.app` in your
Zotero profile's `extensions` folder whose only content is the absolute path to `plugins/zotero`,
then restart Zotero. Set `extensions.zotero.naulon.resource` in the Config Editor to point the
plugin at another naulon.

The code is in `content/`: `plugin.mjs` is everything that touches Zotero, and `pin.mjs`,
`oauth.mjs`, `client.mjs` and `manuscript.mjs` hold the rules, each tested without Zotero.
