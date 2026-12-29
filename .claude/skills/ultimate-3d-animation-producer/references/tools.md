# Tools and connections
| Connection | State |
| --- | --- |
| `studio` MCP server (`.mcp.json`) | In Claude Code on this repository: health, guide, check, review, production status, media inspection, headless Blender Python |
| `mcp/worker.js` | For ordinary Claude chats. Works only after the owner sets it up on Cloudflare |
| GitHub | Actions for tests and films, Releases for finished videos |
| ElevenLabs connector | If present in the chat, it spends the owner's credits. Ask first |

Without the MCP server, run the same things with `node tools/studio.mjs`, `node tools/produce.mjs` and `npm run doctor`.

New tool or MCP server: check official source, licence, last update and permissions, then prove it with a real test. A configuration file is not proof.
