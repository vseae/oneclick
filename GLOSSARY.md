# EVMClick Contract Interaction

This context defines the language used by the contract catalog and the contract interaction workspace.

## Contract Workspace

**Contract Catalog**:
The single network-scoped list of imported contracts used for search, selection, management, and opening an interaction panel.
_Avoid_: Main list, contract table

**Contract Directory**:
A named, single-level group of imported contracts within the Contract Catalog, with each contract belonging to at most one directory. Deleting a directory returns its contracts to the ungrouped catalog.
_Avoid_: Contract workspace, contract tab (when referring to a group of contracts)

**Ungrouped Contract**:
An imported contract that does not belong to a Contract Directory.
_Avoid_: Orphaned contract

**Interaction Panel**:
The workspace for reading from and writing to the currently selected contract.
_Avoid_: Contract tab, contract window

**Interaction Draft**:
The raw arguments and optional Value entered for a function signature at a specific contract address on a specific network, including incomplete input. It lasts until the page is refreshed.
_Avoid_: Transaction draft, saved transaction

**Current Contract**:
The one contract whose interaction panel is currently open.
_Avoid_: Active contracts, selected contracts (when referring to multiple items)

**Interaction Address**:
The network-scoped address recorded in the **Contract Catalog** and used as the destination for calls from the **Interaction Panel**.

**ABI Source Address**:
The address whose verified ABI is selected during automatic import. For a proxy, this can be the **Interaction Address** itself or the implementation address on the same network.

**Contract Selection**:
The set of contracts chosen in the current network's Contract Catalog for a bulk move or deletion. This set is independent of the Current Contract open in the Interaction Panel.
_Avoid_: Current contracts, active contracts

**Contract Selection Mode**:
The Contract Catalog state in which contracts are chosen for bulk operations while the Current Contract remains independent.
_Avoid_: Edit mode, interaction mode

**Selector**:
The ABI-derived identifier for a contract function, event, or custom error, shown with its canonical signature.
_Avoid_: Method ID (when the item is an event topic or custom error)

**System Log**:
The network-scoped history of read and write operations performed through interaction panels.
_Avoid_: Main list, activity feed

**Value**:
The amount of the network's native currency attached to a payable write.
_Avoid_: Amount (when referring to the native currency attached to a transaction)

**Simulation**:
An `eth_call` executed as the connected account before a write is sent, shown in the interaction panel as 预演.
_Avoid_: Dry run, test call

**Batch Read**:
Running several read-only calls at once — either multiple methods on one contract or one method across several contracts.
_Avoid_: Multicall (when naming the feature; Multicall3 is the on-chain contract)

## Contract Assistant

**Contract Assistant**:
The conversation in the contract workspace through which a user can operate the Contract Catalog, read contracts, inspect logs, and prepare an Interaction Draft for review.

**On-chain Event Log**:
An event emitted by a contract during a transaction. A transaction receipt contains its event logs and the address that emitted each one.
