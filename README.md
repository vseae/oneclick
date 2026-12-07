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

## Languages

Use the language menu in the top-right corner to choose English, 简体中文, or 繁體中文. EVMClick remembers the choice and sends it with API requests.

API clients can set `Accept-Language` to `en`, `zh-CN`, or `zh-TW`. The API returns the selected locale in `Content-Language` and defaults to Simplified Chinese when no supported language is requested.

```bash
curl -H 'Accept-Language: zh-TW' 'http://localhost:3006/api/contracts/abi?chainId=-1'
```
