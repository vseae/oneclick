"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { useState } from "react";
import { keccak256, toBytes } from "viem";
import { toast } from "sonner";
import { useSpring, animated } from "react-spring";
import { Hash, Copy } from "lucide-react";
import ToolHeader from "@/components/tools/ToolHeader";

export default function Keccak256Tool() {
  const { t } = useLanguage();
  const [input, setInput] = useState("");
  const [hash, setHash] = useState("");

  const fadeIn = useSpring({
    from: { opacity: 0, transform: "translateY(8px)" },
    to: { opacity: 1, transform: "translateY(0)" },
    config: { tension: 280, friction: 24 },
  });

  const resultSpring = useSpring({
    opacity: hash ? 1 : 0,
    transform: hash ? "translateY(0px)" : "translateY(4px)",
    config: { tension: 300, friction: 26 },
  });

  const handleHash = () => {
    if (!input) { toast.error(t("[INPUT_REQUIRED] 请输入要哈希的字符串")); return; }
    try {
      setHash(keccak256(toBytes(input)));
      toast.success(t("[HASH_READY] 哈希生成成功"));
    } catch { toast.error(t("[HASH_FAILED] 生成哈希失败")); }
  };

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("[COPIED] 已复制到剪贴板"));
    } catch { toast.error(t("[COPY_FAILED] 复制失败")); }
  };

  return (
    <animated.div style={fadeIn} className="terminal-card">
      <ToolHeader
        title="Keccak256"
        subtitle={t("计算 UTF-8 文本的 Keccak256 与 selector")}
      />

      <div className="terminal-panel-body space-y-4">
        <div className="border border-[var(--terminal-separator)] bg-[var(--terminal-fill)] p-3 space-y-3">
          <p className="text-[11px] tracking-[0.08em] uppercase text-[var(--terminal-text-secondary)]">{t("[INPUT_TEXT]")}</p>
          <textarea
            id="keccak-input"
            name="keccak-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="terminal-input font-mono text-[13px] resize-none"
            placeholder="transfer(address,uint256)"
            rows={5}
            autoComplete="off"
            spellCheck={false}
          />
        </div>

        <div className="flex gap-2">
          <button className="terminal-btn terminal-btn-primary flex-1" onClick={handleHash}>
            <Hash size={14} aria-hidden="true" />
            <span>{t("GENERATE_HASH")}</span>
          </button>
          <button
            className="terminal-btn terminal-btn-secondary"
            onClick={() => { setInput(""); setHash(""); }}
          >
            {t("CLEAR")}
          </button>
        </div>

        {hash && (
          <animated.div style={resultSpring} className="space-y-3">
            <div className="border border-[var(--terminal-separator)]">
              <div className="px-3 py-2 border-b border-[var(--terminal-separator)] bg-[var(--terminal-fill)] flex items-center justify-between">
                <span className="text-[11px] font-bold tracking-[0.08em] uppercase text-[var(--terminal-text-secondary)]">{t("[FULL_HASH]")}</span>
                <button
                  onClick={() => copyToClipboard(hash)}
                  className="terminal-btn terminal-btn-secondary h-7 px-2"
                  aria-label={t("复制完整哈希")}
                >
                  <Copy size={12} className="text-[var(--terminal-text-secondary)]" aria-hidden="true" />
                </button>
              </div>
              <p className="p-3 text-[13px] font-mono break-all text-[var(--terminal-text)]">{hash}</p>
            </div>

            <div className="border border-[var(--terminal-blue)]/25 bg-[var(--terminal-blue)]/5">
              <div className="px-3 py-2 border-b border-[var(--terminal-blue)]/20 flex items-center justify-between">
                <p className="text-[11px] font-bold tracking-[0.08em] uppercase text-[var(--terminal-blue)]">{t("[SELECTOR_4_BYTES]")}</p>
                <button
                  onClick={() => copyToClipboard(hash.slice(0, 10))}
                  className="terminal-btn terminal-btn-secondary h-7 px-2"
                  aria-label={t("复制函数选择器")}
                >
                  <Copy size={12} className="text-[var(--terminal-blue)]" aria-hidden="true" />
                </button>
              </div>
              <p className="p-3 text-[15px] font-mono font-semibold text-[var(--terminal-text)]">{hash.slice(0, 10)}</p>
              <p className="px-3 pb-3 text-[12px] text-[var(--terminal-text-secondary)]">
                {t("First 4 bytes of Keccak256, commonly used as function selector.")}
              </p>
            </div>
          </animated.div>
        )}
      </div>
    </animated.div>
  );
}
