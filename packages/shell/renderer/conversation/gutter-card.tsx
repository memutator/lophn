import { t } from "@lophn/i18n";
import { Popover, PopoverRow } from "@lophn/ui/overlay";
import { Icon, IconButton } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import { type RefObject, useLayoutEffect, useState } from "react";
import type { SlotSession } from "../../../protocol/plugins/mod.ts";
import { conversationIcons } from "../icons/mod.ts";
import { itemKey, SlotItem, useSlot } from "../plugins/slot.tsx";
import styles from "./gutter-card.module.css";

const CARD_WIDTH = 280;

export function useConversationGutterCard(
  session: SlotSession | null,
  stage: RefObject<HTMLDivElement | null>,
  // 층이 대화를 덮은 동안 머리 단추만 뺀다. 카드는 덮인 대화와 함께 숨어 있고 고른 것과 plugin 상태가 남는다.
  covered: boolean,
) {
  const cards = useSlot("conversation.gutter_card");
  const available = session !== null && cards.length > 0;
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [fits, setFits] = useState(false);

  useLayoutEffect(() => {
    const element = stage.current;
    if (!available || element === null) return;

    const measure = () => {
      const tokens = getComputedStyle(element);
      const columnWidth = parseFloat(
        tokens.getPropertyValue("--page-reading-wide"),
      );
      const padding = parseFloat(
        tokens.getPropertyValue("--layout-pane-padding-wide"),
      );
      const gap = parseFloat(tokens.getPropertyValue("--space-5"));
      // 카드는 대화의 가장자리와 탐색기 사이에서만 자리를 차지한다.
      const width = element.clientWidth;
      setFits((width - columnWidth) / 2 >= CARD_WIDTH + padding + gap);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [available, stage]);

  if (!available) return { trigger: null, card: null };

  const active = cards.find((card) => itemKey(card) === selected);
  const label = t("conversation.button.gutter-cards");
  const content =
    active === undefined ? null : (
      <SlotItem
        key={itemKey(active)}
        registration={active}
        props={{ session }}
      />
    );
  return {
    trigger: covered ? null : (
      <Popover
        open={open}
        onOpenChange={setOpen}
        trigger={
          <IconButton
            icon={conversationIcons.gutterCards}
            label={label}
            variant="ghost"
            size="sm"
          />
        }
      >
        {cards.map((card) => {
          const id = itemKey(card);
          return (
            <PopoverRow
              key={id}
              onSelect={() => {
                setSelected(id);
                if (fits) setOpen(false);
              }}
            >
              {card.title ?? card.contribution}
              {selected === id ? (
                <Icon
                  icon={conversationIcons.current}
                  pixels={iconPixels("small")}
                />
              ) : null}
            </PopoverRow>
          );
        })}
        {active === undefined ? null : (
          <PopoverRow
            onSelect={() => {
              setSelected(null);
              setOpen(false);
            }}
          >
            {t("conversation.button.gutter-card-hide")}
          </PopoverRow>
        )}
        {!fits && content !== null ? (
          <div className={styles.popoverCard} style={{ width: CARD_WIDTH }}>
            {content}
          </div>
        ) : null}
      </Popover>
    ),
    card:
      !fits || active === undefined ? null : (
        <aside
          aria-label={active.title ?? label}
          className={styles.card}
          data-conversation-gutter-card=""
          style={{ width: CARD_WIDTH }}
        >
          {content}
        </aside>
      ),
  };
}
