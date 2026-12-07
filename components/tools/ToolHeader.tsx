"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { useContext, type ReactNode } from "react";
import { ArrowLeft, Maximize2, Minimize2 } from "lucide-react";
import { ToolChromeContext } from "@/components/tools/tool-chrome";

interface ToolHeaderProps {
  title: string;
  subtitle: string;
  action?: ReactNode;
}

export default function ToolHeader({ title, subtitle, action }: ToolHeaderProps) {
  const { t } = useLanguage();
  const chrome = useContext(ToolChromeContext);

  return (
    <div className="terminal-panel-header flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        {chrome && (
          <button
            type="button"
            onClick={chrome.onBack}
            data-tool-back
            className="side-icon h-8 w-8 shrink-0"
            aria-label={t("返回全部工具")}
            data-tooltip={t("全部工具")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0">
          <h2 className="terminal-section-title">{title}</h2>
          <p className="mt-1 text-[12px] leading-snug text-[var(--terminal-text-secondary)]">{subtitle}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {action}
        {chrome && (
          <button
            type="button"
            onClick={chrome.onExpand}
            className="side-icon h-8 w-8 shrink-0"
            aria-label={chrome.expanded ? t("收起工具") : t("展开工具")}
            data-tooltip={chrome.expanded ? t("收起工具") : t("展开工具")}
          >
            {chrome.expanded ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
          </button>
        )}
      </div>
    </div>
  );
}
