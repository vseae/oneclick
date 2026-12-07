"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { Wrench } from "lucide-react";
import styles from "./Header.module.css";

const CustomConnectButton = dynamic(() => import("@/components/CustomConnectButton"), {
  ssr: false,
});

export default function Header() {
  return (
    <header className="terminal-topbar">
      <div className="flex h-full w-full min-w-0 items-center justify-between gap-2 px-3 sm:px-5">
        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          <Image src="/evmclick-mark.png" alt="" width={32} height={32} className="size-8 shrink-0" loading="eager" unoptimized />
          <h1 className={styles.wordmark}>EVMClick</h1>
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
