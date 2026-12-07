"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, FileCode2, FolderInput, MousePointer2, Pencil, Plug, Trash2, X } from "lucide-react";
import ContractAddressActions from "@/components/contracts/ContractAddressActions";

export type SortBy = "newest" | "oldest" | "name-asc" | "name-desc";
export type ContractMenuAction = "open" | "edit" | "selector" | "move" | "delete" | "select" | "exitSelection";

interface MenuPosition {
  x: number;
  y: number;
}

export function ActionMenu({ position, label, onClose, children }: {
  position: MenuPosition;
  label: string;
  onClose: (restoreFocus?: boolean) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const menuItemSelector = '[role="menuitem"]:not(:disabled)';

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>(menuItemSelector)?.focus();
  }, []);

  if (typeof document === "undefined") return null;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(menuItemSelector)
    );
    const index = items.indexOf(document.activeElement as HTMLElement);

    if (event.key === "Escape") {
      event.preventDefault();
      onClose(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    }
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      className="fixed z-[90] max-h-[calc(100dvh-16px)] w-48 overflow-y-auto overscroll-contain rounded-lg border border-[var(--terminal-separator)] bg-[var(--terminal-card)] p-1 shadow-lg"
      style={{ left: position.x, top: position.y }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={handleKeyDown}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose();
      }}
    >
      {children}
    </div>,
    document.body
  );
}

interface ActionsMenuProps {
  position: MenuPosition;
  address: string;
  chainId: number;
  selectionMode: boolean;
  selectedCount: number;
  onAction: (action: ContractMenuAction) => void;
  onCopyAbi: () => void;
  onFetchAbi: () => void;
  onClose: (restoreFocus?: boolean) => void;
}

export function ActionsMenu({ position, address, chainId, selectionMode, selectedCount, onAction, onCopyAbi, onFetchAbi, onClose }: ActionsMenuProps) {
  const { t } = useLanguage();
  return (
    <ActionMenu position={position} label={t("合约操作")} onClose={onClose}>
      <button type="button" role="menuitem" onClick={() => onAction(selectionMode ? "exitSelection" : "select")} className="menu-item">
        {selectionMode ? <X size={14} aria-hidden="true" /> : <MousePointer2 size={14} aria-hidden="true" />}
        {selectionMode ? t("退出选择") : t("选中")}
      </button>
      <div className="my-1 border-t border-[var(--terminal-separator)]" />
      <button type="button" role="menuitem" onClick={() => onAction("open")} className="menu-item">
        <Plug size={14} aria-hidden="true" />{t("打开交互面板")}</button>
      <button type="button" role="menuitem" onClick={() => onAction("edit")} className="menu-item">
        <Pencil size={14} aria-hidden="true" />{t("编辑合约")}</button>
      <ContractAddressActions address={address} chainId={chainId} onMenuAction={() => onClose(true)} />
      <button type="button" role="menuitem" onClick={() => onAction("selector")} className="menu-item">
        <FileCode2 size={14} aria-hidden="true" />{t("查看 Selector")}</button>
      <button type="button" role="menuitem" onClick={onCopyAbi} className="menu-item">
        <Copy size={14} aria-hidden="true" />{t("复制 ABI")}</button>
      <button type="button" role="menuitem" onClick={onFetchAbi} className="menu-item">
        <Download size={14} aria-hidden="true" />{t("拉取 ABI")}</button>
      <button type="button" role="menuitem" onClick={() => onAction("move")} className="menu-item">
        <FolderInput size={14} aria-hidden="true" />{selectedCount > 1 ? t("批量移动 ({0})", selectedCount) : t("移动到目录")}
      </button>
      <button type="button" role="menuitem" onClick={() => onAction("delete")} className="menu-item text-[var(--terminal-red)]">
        <Trash2 size={14} aria-hidden="true" />{selectedCount > 1 ? t("批量删除 ({0})", selectedCount) : t("删除合约")}
      </button>
    </ActionMenu>
  );
}

interface SortMenuProps {
  position: MenuPosition;
  sortBy: SortBy;
  onSelect: (value: SortBy) => void;
  onClose: (restoreFocus?: boolean) => void;
}

const SORT_OPTIONS: Array<{ value: SortBy; label: string }> = [
  { value: "newest", label: "最新添加" },
  { value: "oldest", label: "最早添加" },
  { value: "name-asc", label: "名称 A-Z" },
  { value: "name-desc", label: "名称 Z-A" },
];

export function SortMenu({ position, sortBy, onSelect, onClose }: SortMenuProps) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitemradio"]')?.focus();
  }, []);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={t("合约排序")}
      className="fixed z-[90] w-44 rounded-lg border border-[var(--terminal-separator)] bg-[var(--terminal-card)] p-1 shadow-lg"
      style={{ left: position.x, top: position.y }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')
        );
        const index = items.indexOf(document.activeElement as HTMLElement);
        if (event.key === "Escape") {
          event.preventDefault();
          onClose(true);
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          items[(index + 1) % items.length]?.focus();
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          items[(index - 1 + items.length) % items.length]?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose();
      }}
    >
      {SORT_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          role="menuitemradio"
          aria-checked={sortBy === option.value}
          onClick={() => onSelect(option.value)}
          className="menu-item"
        >
          {sortBy === option.value ? <Check size={13} className="text-[var(--terminal-blue)]" aria-hidden="true" /> : <span className="w-3" />}
          {t(option.label)}
        </button>
      ))}
    </div>,
    document.body
  );
}
