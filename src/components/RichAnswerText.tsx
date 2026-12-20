import React from 'react';

interface RichAnswerTextProps {
  text: string;
  onCitationClick?: (sourceNumber: number) => void;
  maxCitation?: number;
}

function renderInline(
  line: string,
  keyPrefix: string,
  onCitationClick?: (sourceNumber: number) => void,
  maxCitation = 99
): React.ReactNode[] {
  // Split on [Source N], **bold**, and `code` without using dangerouslySetInnerHTML
  const tokenRegex = /(\[Source\s+\d+\]|\*\*[^*]+\*\*|`[^`]+`)/gi;
  const parts = line.split(tokenRegex);

  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (!part) return null;

    const citationMatch = part.match(/^\[Source\s+(\d+)\]$/i);
    if (citationMatch) {
      const num = Number(citationMatch[1]);
      if (num >= 1 && num <= maxCitation && onCitationClick) {
        return (
          <button
            key={key}
            type="button"
            onClick={() => onCitationClick(num)}
            className="inline-flex items-baseline mx-0.5 px-1.5 py-0.25 text-[12px] font-mono font-medium text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            aria-label={`Jump to source ${num}`}
          >
            [{num}]
          </button>
        );
      }
      return (
        <span key={key} className="font-mono text-[12px] text-[#1D4ED8] font-medium">
          {part}
        </span>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-[#0F172A]">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#0F172A] font-mono text-[13px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

export function RichAnswerText({
  text,
  onCitationClick,
  maxCitation = 20,
}: RichAnswerTextProps) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ type: 'ul' | 'ol'; content: string }> = [];

  const flushList = (keyIdx: number) => {
    if (listItems.length === 0) return;
    const listType = listItems[0].type;
    const items = listItems.map((item, idx) => (
      <li key={`li-${keyIdx}-${idx}`} className="leading-relaxed text-[#1E293B]">
        {renderInline(item.content, `li-${keyIdx}-${idx}`, onCitationClick, maxCitation)}
      </li>
    ));
    blocks.push(
      listType === 'ol' ? (
        <ol
          key={`list-${keyIdx}`}
          className="my-2.5 pl-5 list-decimal space-y-1.5 text-[15px] text-[#1E293B]"
        >
          {items}
        </ol>
      ) : (
        <ul
          key={`list-${keyIdx}`}
          className="my-2.5 pl-5 list-disc space-y-1.5 text-[15px] text-[#1E293B]"
        >
          {items}
        </ul>
      )
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    const orderedMatch = line.match(/^\d+\.\s+(.*)$/);

    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].type !== 'ul') flushList(idx);
      listItems.push({ type: 'ul', content: bulletMatch[1] });
      return;
    }

    if (orderedMatch) {
      if (listItems.length > 0 && listItems[0].type !== 'ol') flushList(idx);
      listItems.push({ type: 'ol', content: orderedMatch[1] });
      return;
    }

    flushList(idx);
    blocks.push(
      <p key={`p-${idx}`} className="text-[15px] leading-[1.65] text-[#1E293B] my-2 first:mt-0 last:mb-0">
        {renderInline(line, `p-${idx}`, onCitationClick, maxCitation)}
      </p>
    );
  });

  flushList(lines.length);

  return <div className="max-w-[72ch]">{blocks}</div>;
}
