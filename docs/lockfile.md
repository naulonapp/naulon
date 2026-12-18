# Evidence lockfile

An evidence lockfile records what each cited sentence of one manuscript version stood on: the passage of the cited
work it was graded against, the text that passage came from, the grade, and the judge that gave it. Every passage is
pinned by its SHA-256, so a reader can check a lockfile without trusting whoever built it.

The format is open (MIT). The JSON Schema ships in `@naulon/shared` as `lockfile.schema.json`, and the reference
verifier is `verifyLockfile` in the same package. It runs on WebCrypto, so it works the same in Node and in a browser.

## Shape

```json
{
  "format": "naulon-lockfile/2",
  "body_sha256": "<sha256 of the manuscript text the claims were read from>",
  "built": "2026-12-18T09:00:00.000Z",
  "claims": [
    {
      "key": "c1",
      "sentence": "In a model of cortical circuits, top-down beta rhythms support attention (Lee et al., 2013).",
      "reference": "Lee, J. H., Whittington, M. A., & Kopell, N. J. (2013). ...",
      "work": "doi:10.1371/journal.pcbi.1003164",
      "grade": "supports",
      "reason": "The paper states it in its abstract.",
      "passage": {
        "sha256": "<sha256 of the passage's words>",
        "paragraph": "<sha256 of the paragraph holding it>",
        "version": 1,
        "section": "Abstract",
        "text": "Top-down beta rhythms support selective attention ...",
        "quote": { "start": 9, "end": 49, "sha256": "<sha256 of the quoted words>", "inText": { "start": 9, "end": 49 } }
      },
      "text": { "sha256": "<sha256 of the full text>", "source": "https://...", "licence": "cc-by", "fetchedAt": "..." },
      "judge": { "version": "j2-4f1a2b" }
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `format` | `naulon-lockfile/2`. A verifier also reads `naulon-lockfile/1`, which named its judge `{ model, prompt }`. A lockfile is never rewritten into a newer format, because its bytes are its address. |
| `body_sha256` | SHA-256 of the manuscript text the sentences were read from. |
| `built` | When it was built, ISO 8601. |
| `claims[].grade` | `supports`, `partly`, `does_not_support`, `contradicts` or `cannot_assess`, or null when the sentence was not graded. Keep an unknown word as written. |
| `claims[].passage` | The passage graded against. `sha256` and `text` are null where the work's licence withholds its words; `paragraph` still names the paragraph by hash. |
| `claims[].passage.quote` | The words the grade stood on, as UTF-16 offsets into the paragraph and their SHA-256. `inText` indexes `passage.text` when the words fall inside it. `norm` hashes the words after normalising them, for searching a reader's own copy of the paper. |
| `claims[].text` | The full text the passage came from: its hash, where it was read, its licence, when it was fetched. |
| `claims[].judge` | The judge, by a public version string that names no model. |
| `claims[].receipt` | Present when the text was bought from its publisher: what the read cost and the author's share, in integer micro-USDC, the settlement reference, the licence token, and how it was settled. |
| `claims[].fix` | Present when most of the sentence came from a fix its writer accepted: `rewrite` or `figure`. |
| `growth` | Optional. Each version up to this one: number, day, word count and text hash. |
| `hash` | Optional. The address the file names for itself, as a downloaded lockfile carries it. It is removed before sealing. |

Optional fields are left out when they do not apply, never written as null, so adding one to the format does not
change the address of a lockfile that has no use for it.

## Address

A lockfile's address is the lowercase hex SHA-256 of its sealed canonical JSON:

1. **Seal.** Remove the top-level `hash`, if the file carries one, and `text` from every `passage`. Keep everything else,
   the passage's own `sha256` included.
2. **Canonicalise.** Write the sealed value as JSON with every object's keys sorted by UTF-16 code unit, no whitespace,
   and strings escaped as `JSON.stringify` escapes them. A missing value inside an array is written as `null`.
3. **Hash.** SHA-256 of the UTF-8 bytes, as lowercase hex.

Sealing is what lets a publisher withhold the words of a closed-licence passage and still serve a lockfile under the
same address: the reader recomputes the address from what they were shown, then checks each passage whose words they
were shown against its `sha256`.

## Verifying

`verifyLockfile(address, lockfile)` makes every check the lockfile allows:

- the format is one it reads;
- the recomputed address equals the one it was published under, and the one the file names as `hash`, if it names one;
- each passage with words shown hashes to its `sha256`;
- each quote with `inText` hashes to its `sha256` over `passage.text.slice(start, end)`, and offsets outside the text
  fail rather than being skipped.

A passage whose words are withheld (null or empty) is reported as `null`: not checked, and not failed. Words shown
with no `sha256` fail. To check it, read the paragraph
from your own copy of the work and hash it.

```ts
import { verifyLockfile } from "@naulon/shared";

const verdict = await verifyLockfile(address, lockfile);
if (!verdict.ok) console.log(verdict.address, verdict.named, verdict.passages, verdict.quotes);
```

A lockfile downloaded from naulon names its own address as `hash`, so it can be checked on its own:
`verifyLockfile(lockfile.hash, lockfile)`. That proves the file is whole, not who published it: compare the address with
the one you were given.

## Test vector

`examples/lockfile/lockfile.json` in this repository has one passage shown with a quote and one withheld. Its address
is:

```
5b96ac877c2c066d977bb1bc4476344e77a6e2bc7d51460a24e64e2ad946eaab
```

A second implementation is correct when it computes that address from that file, and still computes it after the
shown passage's `text` is removed.
