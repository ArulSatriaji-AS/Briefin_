import React from 'react';

interface MarkdownWithTimestampsProps {
  content: string;
  onJumpToTime?: (seconds: number) => void;
}

function parseTimestampToSeconds(ts: string): number {
  const parts = ts.split(':').map(Number);
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

function renderInlineTokens(
  text: string,
  onJumpToTime?: (seconds: number) => void,
  keyPrefix = 'in'
): React.ReactNode[] {
  // Split by clickable timestamps [MM:SS] or [H:MM:SS] and **bold**
  const tokenRegex = /(\[\d{1,2}:\d{2}(?::\d{2})?\]|\*\*[^*]+\*\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (/^\[\d{1,2}:\d{2}(?::\d{2})?\]$/.test(part)) {
      const inner = part.slice(1, -1);
      const sec = parseTimestampToSeconds(inner);
      if (onJumpToTime) {
        return (
          <button
            key={`${keyPrefix}-ts-${idx}`}
            type="button"
            onClick={() => onJumpToTime(sec)}
            className="mx-0.5 inline-flex items-center rounded-md bg-[#2563EB]/10 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-[#2563EB] hover:bg-[#2563EB] hover:text-white transition-colors"
            title={`Lompat ke ${inner}`}
          >
            {inner}
          </button>
        );
      }
      return (
        <span key={`${keyPrefix}-ts-${idx}`} className="font-mono-tabular text-xs font-semibold text-[#2563EB]">
          [{inner}]
        </span>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-[#0D1B2E]">
          {part.slice(2, -2)}
        </strong>
      );
    }

    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
  });
}

export const MarkdownWithTimestamps: React.FC<MarkdownWithTimestampsProps> = ({ content, onJumpToTime }) => {
  const lines = content.split('\n');

  return (
    <div className="space-y-2 text-sm leading-relaxed text-[#334155]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (line.startsWith('### ') || line.startsWith('## ') || line.startsWith('# ')) {
          const cleanHeading = line.replace(/^#{1,3}\s+/, '');
          return (
            <h4 key={idx} className="pt-2 text-sm font-bold text-[#0D1B2E]">
              {renderInlineTokens(cleanHeading, onJumpToTime, `h-${idx}`)}
            </h4>
          );
        }

        if (/^[-*•]\s+/.test(line)) {
          const itemText = line.replace(/^[-*•]\s+/, '');
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-1">
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#2563EB] shrink-0" />
              <div className="flex-1">{renderInlineTokens(itemText, onJumpToTime, `li-${idx}`)}</div>
            </div>
          );
        }

        if (/^\d+\.\s+/.test(line)) {
          const match = line.match(/^(\d+\.)\s+(.*)$/);
          if (match) {
            return (
              <div key={idx} className="flex items-start gap-2 pl-1">
                <span className="font-mono-tabular text-xs font-bold text-[#2563EB] mt-0.5 shrink-0">
                  {match[1]}
                </span>
                <div className="flex-1">{renderInlineTokens(match[2], onJumpToTime, `ol-${idx}`)}</div>
              </div>
            );
          }
        }

        return <p key={idx}>{renderInlineTokens(line, onJumpToTime, `p-${idx}`)}</p>;
      })}
    </div>
  );
};
