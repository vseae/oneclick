"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { useState } from "react";
import { useSpring, animated } from "react-spring";
import ConvertField from "@/components/tools/ConvertField";
import ToolHeader from "@/components/tools/ToolHeader";
import {
  bytes32ToString,
  normalizeBytes32,
  stringToBytes32,
  utf8ByteLength,
} from "@/lib/convert";

/**
 * Solidity stores short strings in `bytes32` as right zero padded UTF-8, which
 * is why both sides of this tool stay editable and update each other.
 */
export default function StringBytes32Tool() {
  const { t } = useLanguage();
  const [input, setInput] = useState<{ field: "string" | "bytes32"; value: string }>({ field: "string", value: "" });

  const fadeIn = useSpring({
    from: { opacity: 0, transform: "translateY(8px)" },
    to: { opacity: 1, transform: "translateY(0)" },
    config: { tension: 280, friction: 24 },
  });

  const encoded = input.field === "string" && input.value ? stringToBytes32(input.value, t) : null;
  const normalized = input.field === "bytes32" && input.value.trim() ? normalizeBytes32(input.value, t) : null;
  const decoded = normalized?.ok ? bytes32ToString(normalized.value, t) : null;
  const stringValue = input.field === "string" ? input.value : decoded?.ok ? decoded.value : "";
  const bytes32Value = input.field === "bytes32" ? input.value : encoded?.ok ? encoded.value : "";
  const stringError = encoded && !encoded.ok ? encoded.error : decoded && !decoded.ok ? decoded.error : null;
  const bytes32Error = normalized && !normalized.ok ? normalized.error : null;
  const usedBytes = utf8ByteLength(stringValue);

  return (
    <animated.div style={fadeIn} className="terminal-card">
      <ToolHeader
        title={t("String ↔ Bytes32")}
        subtitle={t("UTF-8 字符串与 bytes32 互转（右补零，最多 32 字节）")}
      />

      <div className="terminal-panel-body space-y-3">
        <ConvertField
          label={t("String")}
          value={stringValue}
          onChange={(value) => setInput({ field: "string", value })}
          error={stringError}
          hint={t("{0} / 32 字节{1}", usedBytes, usedBytes >= 32 ? t("（已满）") : "")}
          placeholder={t("例如 USDC")}
          inputMode="text"
        />

        <ConvertField
          label="Bytes32"
          value={bytes32Value}
          onChange={(value) => setInput({ field: "bytes32", value })}
          error={bytes32Error}
          hint={t("0x + 64 位十六进制；不足 32 字节会自动右补零")}
          placeholder="0x0000…"
          inputMode="text"
        />

        <p className="border-t border-[var(--terminal-separator)] pt-3 text-[10px] leading-snug text-[var(--terminal-text-secondary)]">
          {t("解码时以第一个")} <code className="font-mono text-[var(--terminal-text)]">00</code> {t("字节作为结束符， 因此不满 32 字节的标识符可以正常还原；哈希类数据会提示不是合法 UTF-8。")}
        </p>
      </div>
    </animated.div>
  );
}
