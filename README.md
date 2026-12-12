# SecureChat frontend

SecureChat is a one-to-one messaging frontend connected to the SecureChat API for account registration, sign-in, conversation history, real-time text messages, presence, and WebRTC peer-to-peer file transfers. React, Vite, Tailwind CSS, React Router, Lucide, Motion, and locally bundled Inter fonts provide the interface. The JWT session and light or dark theme preference persist in the browser.

## Run in VS Code on Windows

1. Extract the ZIP. In VS Code, use **File → Open Folder** and open the extracted `securechat-frontend` directory that contains `package.json`.
2. Make sure Node.js 24 LTS with npm is available if running outside this Codex session. If it's missing, use the Windows installer, then open a new VS Code PowerShell terminal. [Download Node.js](https://nodejs.org/en/download)

   Run these commands from the project directory.

   ```powershell
   node --version
   npm.cmd --version
   npx.cmd --yes pnpm@11.25.0 install --frozen-lockfile
   npm.cmd run dev -- --open
   ```

3. Start the backend at `http://localhost:5243`, then open the Local URL Vite prints, normally `http://127.0.0.1:5173/`. Register an account or sign in with an existing backend account. The development CORS policy allows those local frontend origins for API and SignalR requests. Change `VITE_API_URL` in `.env` when the backend runs at another address. In production, route `/api` and `/hubs` through a same-origin reverse proxy.

   ```powershell
   npm.cmd test
   npm.cmd run build
   npm.cmd run preview -- --open
   ```

The dependency install uses the package registry. Running the application contacts the configured SecureChat backend.

On the Windows device where this project was built, Codex used its bundled Node and pnpm. With the project already installed, a PowerShell terminal in this directory can start Vite with that same runtime even when npm is unavailable.

```powershell
$secureChatNode = "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
& $secureChatNode .\node_modules\vite\bin\vite.js --open
```

## Try SecureChat

- **Messages.** Conversations and paged history load from the backend. Send a message with Enter, or use Shift+Enter for a line break. Messages are sent through the authenticated SignalR `/hubs/chat` hub and received using its `ReceiveMessage` event.
- **Directory.** Select **New conversation** to search the authenticated users returned by `GET /api/Users`. Starting a chat uses `POST /api/Conversations/direct/{targetUserId}`.
- **Session.** Login and registration call `/api/Auth/login` and `/api/Auth/register`. The JWT is kept in local storage until its backend-provided expiration; refreshing the page restores the session and reconnects SignalR. Sign out removes the saved token.
- **Presence.** The frontend loads online user IDs from `GET /api/WebRtc/presence` and updates contact status from the SignalR `UserPresenceChanged` event.
- **Module 3 file transfers.** Attach or drop a file in a conversation with both participants online. The frontend requests STUN/TURN configuration from `GET /api/WebRtc/ice-servers`, then uses SignalR on `/hubs/chat` for `InitiateFileTransfer`, WebRTC offer/answer and ICE-candidate signaling, and `CompleteP2PFileTransfer`. The file bytes travel directly between peers over a WebRTC data channel; the backend records only file metadata in chat history. Offline-recipient storage fallback is not implemented by this backend.
- **Responsive layout.** On desktop, the info button collapses the conversation details. On a phone-sized screen it opens a drawer, and the Messages, Files and Profile tabs appear on the workspace views. The back button returns from a full-screen chat to the message list.

## Source and backend integration

| Location | Responsibility |
| --- | --- |
| `src/ui/` | Routes, account screens, workspace, message history, composer, file cards, dialogs and settings |
| `src/styles.css` | Tailwind entry, theme variables and responsive styles |
| `src/content/en.js` | English UI labels, status copy, validation feedback and instructions |
| `src/services/mock.js` | Frontend state adapter for demo and backend authentication, users, conversations, messages, presence and transfers |
| `src/services/backend.js` | Authenticated HTTP requests and SignalR client for chat, presence and WebRTC signaling |
| `src/services/p2p.js` | WebRTC peer connection, signaling, chunked data-channel transfer and transfer lifecycle |
| `src/services/rules.js` | Form and message validation |
| `src/services/deque.js` | Message window with append, prepend and ID deduplication |
| `src/services/seed.js` | Demo utility data for service tests |
| `test/` | Backend request contract and demo utility tests using Node's built-in test runner |

The backend supports WebRTC signaling and records completed P2P file metadata, but does not store or serve file bytes. Profile editing, password change, and message-read endpoints are not exposed, so those actions remain unavailable in backend mode.

| Adapter | Backend integration |
| --- | --- |
| `auth` | `/api/Auth/login` and `/api/Auth/register`; JWT bearer token persisted until expiry |
| `directory` | `GET /api/Users` |
| `chat` | `GET /api/Conversations`, `POST /api/Conversations/direct/{targetUserId}`, and `GET /api/Conversations/{id}/messages?page=&pageSize=` |
| `presence` | `GET /api/WebRtc/presence` and SignalR `UserPresenceChanged` |
| `realtime` | Authenticated SignalR connection at `/hubs/chat`; invokes `SendMessage` and handles `ReceiveMessage` |
| `WebRTC` | `GET /api/WebRtc/ice-servers`; SignalR file-transfer initiation, offer/answer/ICE signaling, and completion metadata |

## Verification

`npm.cmd test` checks the backend request paths and bearer headers alongside frontend utility behaviors, including peer-transfer failure handling. The production build is generated by `npm.cmd run build`.

The backend integration is verified with the production build and frontend unit tests. Live authentication and SignalR behavior require the backend to be running with its database configured.

