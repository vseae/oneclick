"use client";

import { useChat } from "@ai-sdk/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { ArrowUp, ChevronRight, CircleAlert, LoaderCircle, MessageSquare, Square, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AgentModelPicker, useAgentModelPicker } from "@/components/agent/AgentModelPicker";
import { Button } from "@/components/ui/button";
import { Message, MessageContent, MessageGroup } from "@/components/ui/message";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { contractReferenceSchema, interactionDraftSchema, type AgentInteractionDraft, type ContractReference } from "@/lib/agent/contracts";
import { SUPPORTED_CHAINS } from "@/lib/chains";
import type { ContractRecord } from "@/lib/types";

interface WorkspaceAgentProps {
  chainId?: number;
  currentContract: ContractRecord | null;
  onOpenContract: (contract: ContractReference, draft?: AgentInteractionDraft) => Promise<void>;
  onWorkspaceChanged: () => void | Promise<void>;
}

interface ChatSession {
  messages: UIMessage[];
  configured: boolean;
}

const sessionQueryKey = ["workspace-agent-session"];

async function loadChat(): Promise<ChatSession> {
  const response = await fetch("/api/chat", { cache: "no-store" });
  if (!response.ok) throw new Error("Chat history could not be loaded.");
  return response.json();
}

const toolLabels: Record<string, string> = {
  list_contract_directories: "列出合约目录",
  list_directory_contracts: "列出目录中的合约",
  list_contracts: "搜索合约目录",
  import_contract: "导入合约",
  inspect_contract: "查看 ABI",
  read_contract: "读取合约",
  prepare_write: "准备交易草稿",
  list_system_log: "查看系统日志",
  decode_receipt_logs: "解码链上事件",
  use_evm_tool: "运行 EVM 工具",
  batch_read_contracts: "批量读取",
  abi_selectors: "解析 ABI 选择器",
  lookup_signature: "签名反查",
  encode_calldata: "编码器",
  decode_calldata: "Calldata 解码",
  decode_transaction: "交易解码",
  decode_raw_log: "原始日志解码",
  inspect_diamond: "Diamond 解析",
  convert_base: "进制转换",
  convert_timestamp: "时间戳 ↔ UTC",
};

export default function WorkspaceAgent(props: WorkspaceAgentProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div className="fixed end-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[46] sm:end-6 sm:bottom-6">
      {started && (
        <section
          id="workspace-agent"
          aria-labelledby="workspace-agent-title"
          hidden={!open}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              close();
            }
          }}
          className="absolute end-0 bottom-[calc(100%+0.75rem)] w-[min(27rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border bg-background text-foreground shadow-xl"
        >
          <AgentPanel {...props} open={open} onClose={close} />
        </section>
      )}
      <Button
        ref={trigger}
        size="lg"
        aria-expanded={open}
        aria-controls={started ? "workspace-agent" : undefined}
        className="h-11 gap-2 rounded-full px-4 shadow-md"
        onClick={() => {
          if (open) close();
          else {
            setStarted(true);
            setOpen(true);
          }
        }}
      >
        {open ? <X aria-hidden="true" /> : <MessageSquare aria-hidden="true" />}
        {t("合约助手")}
      </Button>
    </div>
  );
}

function AgentPanel({ open, onClose, ...props }: WorkspaceAgentProps & { open: boolean; onClose: () => void }) {
  const { t } = useLanguage();
  const session = useQuery({
    queryKey: sessionQueryKey,
    queryFn: loadChat,
    staleTime: Infinity,
    retry: false,
  });
  return (
    <div className="flex h-[min(36rem,calc(100dvh-6rem))] flex-col">
      {!session.isSuccess && <AgentPanelHeader {...props} open={open} onClose={onClose} />}
      {session.isPending ? (
        <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground" role="status">
          <LoaderCircle className="size-4 motion-safe:animate-spin" />{t("正在加载对话")}
        </p>
      ) : session.isError ? (
        <div className="space-y-2 p-4" role="alert">
          <p className="text-sm">{t("无法加载对话")}</p>
          <Button variant="outline" size="sm" onClick={() => void session.refetch()}>{t("重试")}</Button>
        </div>
      ) : (
        <AgentConversation {...props} session={session.data} open={open} onClose={onClose} />
      )}
    </div>
  );
}

function AgentPanelHeader({
  chainId, currentContract, open, onClose, children,
}: Pick<WorkspaceAgentProps, "chainId" | "currentContract"> & { open: boolean; onClose: () => void; children?: ReactNode }) {
  const { t } = useLanguage();
  const closeButton = useRef<HTMLButtonElement>(null);
  const network = SUPPORTED_CHAINS.find(({ id }) => id === chainId)?.name ?? chainId;
  useEffect(() => {
    if (open) closeButton.current?.focus();
  }, [open]);

  return (
    <header className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
      <div className="min-w-0">
        <h2 id="workspace-agent-title" className="text-sm font-semibold">{t("合约助手")}</h2>
        <p className="mt-0.5 truncate text-xs text-muted-foreground" title={currentContract?.address}>
          {network ?? t("未选择网络")}{currentContract ? ` · ${currentContract.name}` : ""}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {children}
        <Button ref={closeButton} size="icon" variant="ghost" aria-label={t("关闭助手")} onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}

function AgentConversation({
  session, chainId, currentContract, onOpenContract, onWorkspaceChanged, open, onClose,
}: WorkspaceAgentProps & { session: ChatSession; open: boolean; onClose: () => void }) {
  const { t, locale } = useLanguage();
  const queryClient = useQueryClient();
  const picker = useAgentModelPicker();
  const [input, setInput] = useState("");
  const [actionError, setActionError] = useState("");
  const [applying, setApplying] = useState(false);
  const [clearing, setClearing] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const compose = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const submittedContext = useRef<{ chainId?: number; contractId?: number }>(null);
  const [transport] = useState(() => new DefaultChatTransport({
    api: "/api/chat",
    prepareSendMessagesRequest: ({ messages, body }) => ({
      body: { ...body, message: messages.at(-1) },
    }),
  }));

  const { messages, setMessages, sendMessage, status, stop, error, clearError } = useChat({
    messages: session.messages,
    transport,
    experimental_throttle: 60,
    onFinish: ({ message }) => {
      const lastImport = message.parts.findLast((part) => isToolUIPart(part) && getToolName(part) === "import_contract" &&
        part.state === "output-available" && (part.output as { status?: string } | undefined)?.status === "imported");
      const refresh = onWorkspaceChanged();
      if (lastImport && isToolUIPart(lastImport) && lastImport.state === "output-available") {
        const imported = contractReferenceSchema.safeParse((lastImport.output as { contract?: unknown }).contract);
        if (imported.success && submittedContext.current?.chainId === chainId &&
          submittedContext.current?.contractId === currentContract?.id && imported.data.chainId === chainId) {
          void Promise.resolve(refresh).then(() => onOpenContract(imported.data)).catch(() => {});
        }
      }
    },
  });
  const busy = status === "submitted" || status === "streaming";
  const starters = ["导入一个合约", "查看最近的系统日志", "把 1 ETH 转成 wei"];

  useEffect(() => {
    const node = scroll.current;
    if (open && node && follow.current) node.scrollTop = node.scrollHeight;
  }, [messages, open, busy]);

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = input.trim();
    if (!text || busy || clearing || !session.configured || !picker.model) return;
    setInput("");
    setActionError("");
    clearError();
    follow.current = true;
    submittedContext.current = { chainId, contractId: currentContract?.id };
    void sendMessage({ text }, {
      body: {
        model: picker.model.id,
        reasoning: picker.reasoning,
        context: { chainId: chainId ?? null, contractId: currentContract?.id ?? null, locale },
      },
    });
  }

  async function clearConversation() {
    if (!confirm(t("确定清空当前会话？此操作无法撤销。"))) return;
    setClearing(true);
    setActionError("");
    try {
      const response = await fetch("/api/chat", { method: "DELETE" });
      if (response.status === 409) {
        setActionError(t("会话正在回复，请稍后再试。"));
      } else if (!response.ok) {
        setActionError(t("无法清空会话，请重试。"));
      } else {
        follow.current = true;
        clearError();
        setMessages([]);
        queryClient.setQueryData<ChatSession>(sessionQueryKey, { ...session, messages: [] });
        compose.current?.focus();
      }
    } catch {
      setActionError(t("无法清空会话，请重试。"));
    } finally {
      setClearing(false);
    }
  }

  async function apply(contract: ContractReference, draft?: AgentInteractionDraft) {
    if (applying) return;
    setApplying(true);
    setActionError("");
    try {
      await onOpenContract(contract, draft);
      onClose();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("无法打开合约"));
    } finally {
      setApplying(false);
    }
  }

  return (
    <>
      <AgentPanelHeader chainId={chainId} currentContract={currentContract} open={open} onClose={onClose}>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={!messages.length || busy || clearing || applying}
          onClick={() => void clearConversation()}
        >
          {t("清空会话")}
        </Button>
      </AgentPanelHeader>
      <AgentModelPicker picker={picker} disabled={busy} />
      <div
        ref={scroll}
        role="log"
        aria-label={t("聊天记录")}
        aria-live="polite"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        onScroll={(event) => {
          const node = event.currentTarget;
          follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 72;
        }}
      >
        {messages.length ? (
          <MessageGroup className="gap-4">
            {messages.map((message) => (
              <Message key={message.id} align={message.role === "user" ? "end" : "start"}>
                <MessageContent>
                  {message.parts.map((part, index) => {
                    if (part.type === "text") {
                      return <p key={index} data-slot="text" className={message.role === "user"
                        ? "max-w-[90%] whitespace-pre-wrap rounded-xl rounded-se-sm bg-primary/10 px-3 py-2 leading-relaxed [overflow-wrap:anywhere]"
                        : "whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]"}>{part.text}</p>;
                    }
                    if (!isToolUIPart(part)) return null;
                    const name = getToolName(part);
                    const label = t(toolLabels[name] ?? "运行工具");
                    if (part.state === "output-error") {
                      return <p key={part.toolCallId} className="rounded-lg border px-3 py-2 text-xs text-destructive">
                        {label} · {part.errorText}
                      </p>;
                    }
                    if (part.state !== "output-available") {
                      return <p key={part.toolCallId} className="flex items-center gap-2 text-xs text-muted-foreground">
                        {busy && <LoaderCircle className="size-3 motion-safe:animate-spin" aria-hidden="true" />}
                        {label} · {t(busy ? "正在执行" : "已中止")}
                      </p>;
                    }
                    return <AgentToolResult key={part.toolCallId} label={label} name={name} output={part.output} disabled={applying || clearing} onApply={apply} />;
                  })}
                </MessageContent>
              </Message>
            ))}
          </MessageGroup>
        ) : (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-muted-foreground">{t("用对话导入合约、读取数据、解码事件或准备交易。")}</p>
            <div className="flex flex-col items-start gap-2">
              {starters.map((starter) => (
                <Button key={starter} variant="outline" size="sm" className="max-w-full" disabled={!session.configured} onClick={() => {
                  const example = starter === "导入一个合约" ? t("导入合约 ") : t(starter);
                  setInput(example);
                  compose.current?.focus();
                }}>
                  {t(starter)}<ChevronRight aria-hidden="true" />
                </Button>
              ))}
            </div>
          </div>
        )}
        {status === "submitted" && <p role="status" className="mt-3 text-xs text-muted-foreground">{t("正在回复")}</p>}
      </div>
      <form onSubmit={send} className="shrink-0 space-y-2 border-t p-3">
        {!session.configured && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            {t("请在服务端配置至少一家模型服务商的 API Key，然后刷新页面。")}
          </p>
        )}
        {(error || actionError) && (
          <p role="alert" className="max-h-16 overflow-auto break-words text-xs text-destructive">
            {actionError || formatChatError(error?.message, t("请求失败，请重试。"))}
          </p>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            ref={compose}
            aria-label={t("发送给合约助手")}
            placeholder={t("输入消息")}
            value={input}
            maxLength={32000}
            rows={1}
            className="max-h-32 min-h-9 resize-none bg-background leading-[18px]"
            disabled={!session.configured}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {busy ? (
            <Button size="icon" variant="outline" type="button" aria-label={t("停止回复")} onClick={() => void stop()}>
              <Square aria-hidden="true" />
            </Button>
          ) : (
            <Button size="icon" type="submit" aria-label={t("发送消息")} disabled={clearing || !session.configured || !picker.model || !input.trim()}>
              <ArrowUp aria-hidden="true" />
            </Button>
          )}
        </div>
      </form>
    </>
  );
}

function formatChatError(message: string | undefined, fallback: string) {
  if (!message) return fallback;
  try {
    const body = JSON.parse(message) as { error?: string };
    return body.error ?? fallback;
  } catch {
    return message;
  }
}

function AgentToolResult({
  label, name, output, disabled, onApply,
}: {
  label: string;
  name: string;
  output: unknown;
  disabled: boolean;
  onApply: (contract: ContractReference, draft?: AgentInteractionDraft) => Promise<void>;
}) {
  const { t } = useLanguage();
  const draft = name === "prepare_write" ? interactionDraftSchema.safeParse(output).data : undefined;
  const record = output as { status?: string; contract?: unknown; result?: unknown; signature?: string; error?: string } | null;
  const imported = name === "import_contract" ? contractReferenceSchema.safeParse(record?.contract).data : undefined;
  const contract = draft ?? imported;
  const network = SUPPORTED_CHAINS.find(({ id }) => id === contract?.chainId)?.name ?? contract?.chainId;

  return (
    <div className="max-w-full rounded-lg border bg-muted/30 px-3 py-2 text-xs">
      <p className="break-words font-medium">{label}{record?.signature ? ` · ${record.signature}` : ""}</p>
      {contract ? (
        <>
          <p className="mt-1 break-words text-muted-foreground">{network} · {contract.name}</p>
          <p className="mt-1 break-all font-mono text-muted-foreground">{contract.address}</p>
          {draft && <pre className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap break-all font-mono">
            {JSON.stringify({ args: draft.params, ...(draft.valueInput ? { value: draft.valueInput } : {}) }, null, 2)}
          </pre>}
          <Button type="button" variant="outline" size="sm" className="mt-2" disabled={disabled} onClick={() => void onApply(contract, draft)}>
            {t(draft ? "在交互面板审阅" : "打开合约")}
          </Button>
        </>
      ) : record?.status === "needs_abi" ? (
        <p className="mt-1 text-muted-foreground">{t("未找到已验证 ABI。请在聊天中粘贴 JSON ABI。")}</p>
      ) : name === "read_contract" && typeof record?.result === "string" ? (
        <pre tabIndex={0} className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap break-all rounded bg-background p-2 font-mono">
          {record.result}
        </pre>
      ) : record?.error ? (
        <p className="mt-1 break-words text-destructive">{record.error}</p>
      ) : (
        <details className="mt-1">
          <summary className="cursor-pointer text-muted-foreground">{t("查看结果")}</summary>
          <pre tabIndex={0} className="mt-1 max-h-44 overflow-auto whitespace-pre-wrap break-all rounded bg-background p-2 font-mono">
            {typeof record?.result === "string" ? record.result : JSON.stringify(output, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}
