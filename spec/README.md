# Atelier file shapes

Atelier's core reads and writes only these shapes (decision 12). Engines are adapters around them.

| File | Schema | Written by | Read by |
| --- | --- | --- | --- |
| `atelier-handshake.json` | `handshake.v1.schema.json` | the game (developer step, e.g. AtelierKit's `AtelierInventory`) | Atelier, `readHandshake()` in `core/game/handshake.ts` |
| `atelier-manifest.json` | `manifest.v1.schema.json` | Atelier on export | the game's adapter, Atelier on re-export |

`examples/atelier-handshake.example.json` is a small, engine-neutral handshake that covers all six sprite types. The tests validate it, a manifest from a real export, and (if present on the machine) a private game's handshake at `tests/fixtures/private/`.

## Older short forms

`readHandshake()` still accepts the short index-grid form (`version: 1`, `name`, a hex `palette` list, sprites with pixel rows) and turns it into the full shape, every sprite Fixed. Its schema is `handshake-short.v1.schema.json`. `plan-manifest.v1.schema.json` describes the plan-only manifest from Dec 2026 and is kept for reference; export never writes it.
