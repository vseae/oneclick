# EVMClick

EVMClick is a smart contract interaction tool for EVM networks. It lets you read and call contracts using their ABIs and provides utilities for working with on-chain data.

## Features

- Import, organize, and manage contracts; read and write through a wallet with transaction simulation and gas estimation.
- Batch-read contracts and view transaction and operation history.
- Encode and decode ABIs, transactions, and event logs; look up function and event signatures.
- Use common utilities such as unit conversion and Keccak256 hashing.

## Getting started

Requires Node.js 22 or later and pnpm.

```bash
pnpm install
pnpm dev
```

Open <http://localhost:3006> to browse and manage saved contracts by network. For on-chain calls, connect a browser wallet extension such as MetaMask or Rabby.

To enable server-side ABI lookups on networks listed by Etherscan V2, copy `.env.example` to `.env.local` and set `ETHERSCAN_API_KEY`. Use manual ABI import on other networks or when the key is absent.

The project uses Next.js, React, wagmi, and viem. Contracts and operation history are stored in `data/app.sqlite` on the machine running the server.

```bash
pnpm test   # Run tests
pnpm build  # Build for production
```

## Contract Assistant

Set at least one of `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `ANTHROPIC_API_KEY`, and `DEEPSEEK_API_KEY` in `.env.local` and restart the server. Open **Contract Assistant** from the bottom-right corner to select a provider, model, and reasoning effort. The server reads each configured provider's official model list and uses the AI SDK capability catalog to identify models known to support streamed tool calls. Official reasoning settings take precedence when available. Set `AI_DEFAULT_MODEL` in `provider/model` format to pick an initial model. Provider keys stay on the server.

- Import a contract by network and address. If a verified ABI is unavailable, paste the JSON ABI into a fenced JSON block in the chat. The assistant keeps existing catalog entries.
- Read functions using the configured RPC for the contract's network. Read results are recorded in the System Log. Decode on-chain events by pasting a transaction hash and specifying its network.
- Run Multicall3 batch reads, inspect Diamond facets, look up selectors and event signatures, and encode or decode calldata, transactions, and raw logs. The assistant also handles unit, base, bytes32, and UTC conversions.
- Open a prepared Interaction Draft to review its parameters in the existing Interaction Panel. Use the connected wallet to review and sign the transaction.
- Chat records are stored in SQLite for the browser session identified by its cookie. The assistant retains the 80 most recent messages and passes up to 24 to the model per turn. The existing contract and System Log export format covers those workspace records.

The local server is intended for a trusted workspace. The server sends the chat, the active network and contract, and the tool results needed to answer directly to the selected provider.

## Languages

Use the language menu in the top-right corner to choose English, 简体中文, or 繁體中文. EVMClick remembers the choice and sends it with API requests.

API clients can set `Accept-Language` to `en`, `zh-CN`, or `zh-TW`. The API returns the selected locale in `Content-Language` and defaults to Simplified Chinese when no supported language is requested.

```bash
curl -H 'Accept-Language: zh-TW' 'http://localhost:3006/api/contracts/abi?chainId=-1'
```
