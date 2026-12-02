"use client";

import { useEffect, useRef } from "react";

const BUTTON_SELECTOR = 'button, input[type="button"], input[type="submit"], input[type="reset"], [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], a.side-icon, a.terminal-btn';
const HOVER_DELAY = 600;
const VIEWPORT_PADDING = 8;
const BUTTON_GAP = 6;

function getButton(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>(BUTTON_SELECTOR) : null;
}

function getButtonLabel(button: HTMLElement) {
  const labelledBy = button.getAttribute("aria-labelledby")?.trim().split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent).join(" ").trim();
  const label = button.dataset.tooltip || labelledBy || button.getAttribute("aria-label")
    || (button instanceof HTMLInputElement ? button.value : button.innerText);
  return label?.replace(/\s+/g, " ").trim();
}

export default function ButtonTooltips() {
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tooltip = tooltipRef.current;
    if (!tooltip) return;

    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    let activeButton: HTMLElement | null = null;
    let timeout: number | undefined;

    const hide = () => {
      window.clearTimeout(timeout);
      activeButton = null;
      tooltip.hidden = true;
    };

    const schedule = (button: HTMLElement | null) => {
      if (button === activeButton) return;
      hide();
      if (!button || button.title) return;
      activeButton = button;
      timeout = window.setTimeout(() => {
        const label = getButtonLabel(button);
        if (!button.isConnected || !button.getClientRects().length || !label) {
          hide();
          return;
        }

        tooltip.textContent = label;
        tooltip.hidden = false;
        const bounds = button.getBoundingClientRect();
        const { offsetWidth: width, offsetHeight: height } = tooltip;
        const preferredTop = bounds.top - height - BUTTON_GAP;
        const top = preferredTop >= VIEWPORT_PADDING ? preferredTop : bounds.bottom + BUTTON_GAP;
        const left = bounds.left + (bounds.width - width) / 2;
        tooltip.style.top = `${Math.max(VIEWPORT_PADDING, Math.min(top, window.innerHeight - height - VIEWPORT_PADDING))}px`;
        tooltip.style.left = `${Math.max(VIEWPORT_PADDING, Math.min(left, document.documentElement.clientWidth - width - VIEWPORT_PADDING))}px`;
      }, HOVER_DELAY);
    };

    document.addEventListener("pointerover", (event) => {
      if (event.pointerType !== "touch" && !event.buttons) schedule(getButton(event.target));
    }, options);
    document.addEventListener("pointerout", (event) => {
      if (activeButton && getButton(event.target) === activeButton && getButton(event.relatedTarget) !== activeButton) hide();
    }, options);
    document.addEventListener("focusin", (event) => {
      const button = getButton(event.target);
      if (button?.matches(":focus-visible")) schedule(button);
    }, options);
    document.addEventListener("focusout", (event) => {
      if (activeButton && getButton(event.target) === activeButton) hide();
    }, options);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") hide();
    }, options);
    document.addEventListener("pointerdown", hide, options);
    document.addEventListener("scroll", hide, { ...options, passive: true });
    window.addEventListener("resize", hide, options);
    window.addEventListener("blur", hide, options);

    return () => {
      listeners.abort();
      hide();
    };
  }, []);

  return <div ref={tooltipRef} className="button-tooltip" role="tooltip" hidden />;
}
