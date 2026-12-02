"use client";

import dynamic from "next/dynamic";
import { Terminal, Wrench } from "lucide-react";

const CustomConnectButton = dynamic(() => import("@/components/CustomConnectButton"), {
  ssr: false,
});

export default function Header() {
  return (
    <header className="terminal-topbar">
      <div className="flex h-full w-full min-w-0 items-center justify-between gap-2 px-3 sm:px-5">
        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--terminal-text)] text-white">
            <Terminal size={17} aria-hidden="true" />
          </span>
          <h1 className="text-[17px] leading-none font-semibold tracking-tight">OneClick</h1>
          <span className="ml-1 hidden border-l border-[var(--terminal-separator)] pl-3 text-[13px] text-[var(--terminal-text-secondary)] sm:inline">合约工作台</span>
        </div>

        <div className="flex min-w-0 items-center justify-end gap-1.5">
          <div className="xl:hidden">
            <a
              href="#toolkit"
              className="side-icon h-9 w-9"
              aria-label="跳到工具箱"
              data-tooltip="工具箱"
            >
              <Wrench size={16} aria-hidden="true" />
            </a>
          </div>
          <CustomConnectButton />
        </div>
      </div>
    </header>
  );
}
