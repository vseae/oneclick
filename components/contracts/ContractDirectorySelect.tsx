import { useId } from "react";

import { useLanguage } from "@/contexts/LanguageContext";
import { useDirectories } from "@/lib/queries";

interface ContractDirectorySelectProps {
  chainId?: number;
  directoryId?: number | null;
  onChange: (directoryId?: number | null) => void;
  disabled: boolean;
  batch?: boolean;
}

export default function ContractDirectorySelect({ chainId, directoryId, onChange, disabled, batch }: ContractDirectorySelectProps) {
  const { t } = useLanguage();
  const id = useId();
  const { data: directories = [], isPending, isError } = useDirectories(chainId);
  const unavailable = typeof directoryId === "number" && !directories.some((directory) => directory.id === directoryId);
  const hint = !chainId ? t("请先选择网络。") : isPending ? t("正在加载目录…") : isError ? t("目录加载失败。") : batch ? t("仅应用于当前网络的合约。") : undefined;

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-[var(--terminal-text-secondary)]">{t("目标目录")}</label>
      <select
        id={id}
        className="terminal-input"
        value={directoryId === null ? "ungrouped" : directoryId ?? ""}
        onChange={(event) => {
          const value = event.target.value;
          onChange(value === "" ? undefined : value === "ungrouped" ? null : Number(value));
        }}
        disabled={disabled || !chainId}
        aria-describedby={hint ? `${id}-hint` : undefined}
      >
        <option value="">{t("新合约未分组，已有合约保留原目录")}</option>
        <option value="ungrouped">{t("未分组")}</option>
        {directories.map((directory) => <option key={directory.id} value={directory.id}>{directory.name}</option>)}
        {unavailable && <option value={directoryId} disabled>{t("所选目录不可用")}</option>}
      </select>
      {hint && <p id={`${id}-hint`} className="mt-1 text-[11px] text-[var(--terminal-text-secondary)]">{hint}</p>}
    </div>
  );
}
