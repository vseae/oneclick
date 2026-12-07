"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { useState, useEffect, useRef } from "react";
import {
  ArrowLeftRight,
  Binary,
  Braces,
  ChevronRight,
  Clock,
  Code,
  Coins,
  Diamond,
  FileCode,
  Fingerprint,
  Hash,
  Layers,
  Radio,
  Type,
} from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ToolChromeContext } from "@/components/tools/tool-chrome";
import UnitConverter from "@/components/UnitConverter";
import TokenUnitConverter from "@/components/TokenUnitConverter";
import BaseConversionTool from "@/components/BaseConversionTool";
import StringBytes32Tool from "@/components/StringBytes32Tool";
import UnixEpochTool from "@/components/UnixEpochTool";
import Keccak256Tool from "@/components/Keccak256Tool";
import AbiSelectorTool from "@/components/AbiSelectorTool";
import TxDecoderTool from "@/components/TxDecoderTool";
import EventLogTool from "@/components/EventLogTool";
import SignatureLookupTool from "@/components/SignatureLookupTool";
import EncoderTool from "@/components/EncoderTool";
import BatchReadTool from "@/components/BatchReadTool";
import DiamondTool from "@/components/DiamondTool";

const converters = [
  {
    value: "converter",
    label: "ETH 单位换算",
    description: "Wei / GWei / Ether",
    icon: ArrowLeftRight,
    component: UnitConverter,
  },
  {
    value: "token",
    label: "代币单位换算",
    description: "按代币精度换算",
    icon: Coins,
    component: TokenUnitConverter,
  },
  {
    value: "base",
    label: "进制转换",
    description: "二 / 八 / 十 / 十六进制",
    icon: Binary,
    component: BaseConversionTool,
  },
  {
    value: "bytes32",
    label: "String ↔ Bytes32",
    description: "字符串与 bytes32 互转",
    icon: Type,
    component: StringBytes32Tool,
  },
  {
    value: "epoch",
    label: "时间戳 ↔ UTC",
    description: "Unix 时间戳转换",
    icon: Clock,
    component: UnixEpochTool,
  },
] as const;

const directTools = [
  {
    value: "encoder",
    label: "编码器",
    description: "Calldata / 构造参数",
    icon: Braces,
    component: EncoderTool,
  },
  {
    value: "batch",
    label: "批量读取",
    description: "Multicall3 聚合读取",
    icon: Layers,
    component: BatchReadTool,
  },
  {
    value: "keccak",
    label: "Keccak256",
    description: "文本哈希与选择器",
    icon: Hash,
    component: Keccak256Tool,
  },
  {
    value: "selector",
    label: "Selector",
    description: "解析 ABI 选择器",
    icon: FileCode,
    component: AbiSelectorTool,
  },
  {
    value: "decoder",
    label: "交易解码",
    description: "Calldata / 交易哈希",
    icon: Code,
    component: TxDecoderTool,
  },
  {
    value: "events",
    label: "事件日志",
    description: "回执 / 原始日志解码",
    icon: Radio,
    component: EventLogTool,
  },
  {
    value: "signature",
    label: "签名反查",
    description: "4 字节 / Topic 反查",
    icon: Fingerprint,
    component: SignatureLookupTool,
  },
  {
    value: "diamond",
    label: "Diamond 解析",
    description: "Facet 地址与方法",
    icon: Diamond,
    component: DiamondTool,
  },
] as const;

const toolGroups = [
  { id: "tool-group-converters", label: "换算与转换", tools: converters },
  { id: "tool-group-on-chain", label: "ABI 与链上数据", tools: directTools },
] as const;

const allTools = [...converters, ...directTools];

type ToolValue = (typeof allTools)[number]["value"];

export default function ToolPanel() {
  const { t } = useLanguage();
  const [activeTool, setActiveTool] = useState<ToolValue | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [closedGroups, setClosedGroups] = useState<string[]>([]);
  const activeRef = useRef<HTMLDivElement | null>(null);
  const pendingFocus = useRef<ToolValue | null>(null);
  const toolButtons = useRef<Partial<Record<ToolValue, HTMLButtonElement | null>>>({});

  const active = allTools.find((tool) => tool.value === activeTool);
  const ActiveComponent = active?.component;

  /** Return to the list and restore focus to the tool that was just closed. */
  const handleBack = () => {
    if (activeTool) {
      pendingFocus.current = activeTool;
    }
    setExpanded(false);
    setActiveTool(null);
  };

  const openTool = (value: ToolValue) => {
    pendingFocus.current = null;
    setExpanded(false);
    setActiveTool(value);
  };

  /**
   * Opening a tool resets the internal panel scroll and moves focus into the
   * tool region. Going back restores focus to the originating tool button.
   */
  useEffect(() => {
    if (activeTool) {
      const scroller = activeRef.current?.closest<HTMLElement>(".terminal-main-tools");
      if (window.matchMedia("(min-width: 1280px)").matches) {
        scroller?.scrollTo({ top: 0 });
      } else {
        activeRef.current?.scrollIntoView({ block: "start" });
      }
      const backButton = activeRef.current?.querySelector<HTMLButtonElement>(
        '[data-tool-back]'
      );
      (backButton ?? activeRef.current)?.focus({ preventScroll: true });
      return;
    }

    const value = pendingFocus.current;
    if (value) {
      pendingFocus.current = null;
      toolButtons.current[value]?.focus();
    }
  }, [activeTool]);

  /** Expanded mode gives the same mounted tool the full main-column width. */
  useEffect(() => {
    const grid = activeRef.current?.closest(".terminal-main-grid");
    if (!grid) return;
    grid.classList.toggle("terminal-grid-expanded", expanded);
    return () => grid.classList.remove("terminal-grid-expanded");
  }, [expanded, activeTool]);

  useEffect(() => {
    if (expanded) {
      activeRef.current?.scrollIntoView({ block: "start" });
    }
  }, [expanded]);

  if (active && ActiveComponent) {
    return (
      <ToolChromeContext.Provider
        value={{
          onBack: handleBack,
          onExpand: () => setExpanded((current) => !current),
          expanded,
        }}
      >
        <div
          ref={activeRef}
          id="toolkit"
          role="region"
          aria-label={t(active.label)}
          tabIndex={-1}
          className={
            expanded
              ? "mx-auto w-full max-w-5xl scroll-mt-20 outline-none"
              : "scroll-mt-20 outline-none"
          }
        >
          <ActiveComponent />
        </div>
      </ToolChromeContext.Provider>
    );
  }

  return (
    <section id="toolkit" className="terminal-card scroll-mt-20" aria-label={t("工具面板")}>
      <div className="terminal-panel-header">
        <h2 className="terminal-section-title">{t("工具")}</h2>
      </div>

      <div className="divide-y divide-[var(--terminal-separator)]">
        {toolGroups.map((group) => (
          <Collapsible
            key={group.id}
            open={!closedGroups.includes(group.id)}
            onOpenChange={(open) => setClosedGroups((current) => open ? current.filter((id) => id !== group.id) : [...current, group.id])}
          >
            <h3>
              <CollapsibleTrigger
                aria-controls={closedGroups.includes(group.id) ? undefined : group.id}
                className="group flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left text-[12px] font-semibold text-[var(--terminal-text-secondary)] hover:text-[var(--terminal-text)] focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--terminal-blue)]"
              >
                <ChevronRight size={14} className="transition-transform group-aria-expanded:rotate-90" aria-hidden="true" />
                {t(group.label)}
              </CollapsibleTrigger>
            </h3>
            {/* Base UI registers the panel ID after mount. Set it on the server markup too. */}
            <CollapsibleContent
              id={group.id}
              render={<div id={group.id} />}
              className="grid gap-0.5 px-2 pb-2 sm:grid-cols-2 xl:grid-cols-1"
            >
              {group.tools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.value}
                    ref={(node) => {
                      toolButtons.current[tool.value] = node;
                    }}
                    type="button"
                    onClick={() => openTool(tool.value)}
                    className="group flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--terminal-hover)] focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--terminal-blue)]"
                  >
                    <Icon size={16} strokeWidth={1.75} className="shrink-0 text-[var(--terminal-text-secondary)] group-hover:text-[var(--terminal-blue)]" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] leading-snug font-medium">
                        {t(tool.label)}
                      </span>
                      <span className="block text-[11px] leading-snug text-[var(--terminal-text-secondary)]">
                        {t(tool.description)}
                      </span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-[var(--terminal-text-secondary)] opacity-50 group-hover:opacity-100" aria-hidden="true" />
                  </button>
                );
              })}
            </CollapsibleContent>
          </Collapsible>
        ))}
      </div>
    </section>
  );
}
