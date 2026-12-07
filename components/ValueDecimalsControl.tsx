"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { setValueDecimals, useValueDecimals } from "@/lib/value-decimals";

const PRESETS = [18, 6, 8];

/**
 * Shared precision switch for raw contract values. The preference is global, so
 * changing it here also updates every result in the system log and decides
 * whether copy actions copy the raw or the converted amount.
 */
export default function ValueDecimalsControl({ className }: { className?: string }) {
  const { t } = useLanguage();
  const id = useId();
  const decimals = useValueDecimals();
  const [customMode, setCustomMode] = useState(false);

  const isPreset = decimals === null || PRESETS.includes(decimals);
  const selectValue = customMode
    ? "custom"
    : decimals === null
      ? "raw"
      : PRESETS.includes(decimals)
        ? String(decimals)
        : "custom";
  const showCustomInput = customMode || (!isPreset && decimals !== null);

  const handleSelect = (next: string) => {
    if (next === "raw") {
      setCustomMode(false);
      setValueDecimals(null);
      return;
    }
    if (next === "custom") {
      setCustomMode(true);
      if (decimals === null) setValueDecimals(18);
      return;
    }
    setCustomMode(false);
    setValueDecimals(Number(next));
  };

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-1 ${className ?? ""}`}>
      <label htmlFor={id} className="sr-only">
        {t("结果小数位")}
      </label>
      <div className="relative w-28 shrink-0">
        <select
          id={id}
          value={selectValue}
          onChange={(event) => handleSelect(event.target.value)}
          className="terminal-input h-9 cursor-pointer appearance-none !py-0 !pr-8 !pl-2.5"
          title={t("按此小数位换算结果显示与复制（18 常用于 ETH，6 常用于 USDC，8 常用于 WBTC）")}
        >
          <option value="raw">{t("原始值")}</option>
          <option value="18">{t("18 位小数")}</option>
          <option value="6">{t("6 位小数")}</option>
          <option value="8">{t("8 位小数")}</option>
          <option value="custom">{t("自定义…")}</option>
        </select>
        <ChevronDown size={14} className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--terminal-text-secondary)]" aria-hidden="true" />
      </div>
      {showCustomInput && (
        <div className="w-14 shrink-0">
          <input
            type="number"
            min={0}
            max={255}
            value={decimals ?? ""}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isInteger(next) && next >= 0 && next <= 255) setValueDecimals(next);
            }}
            className="terminal-input h-9 !px-2 !py-0 tabular-nums"
            aria-label={t("自定义小数位")}
          />
        </div>
      )}
    </div>
  );
}
