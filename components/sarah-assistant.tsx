'use client';

import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import { X, SendHorizonal } from 'lucide-react';
import { supabase } from '@/lib/supabase';

type ChatItem = {
  role: 'user' | 'assistant';
  content: string;
};

function normalizeAnswer(content: string) {
  return content
    .replace(/[\u00a0\u202f\u2007]/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '—')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .trim();
}

function renderAssistantAnswer(content: string) {
  const normalized = normalizeAnswer(content);
  const lines = normalized.split(/\r?\n/);
  const blocks: Array<{ type: 'paragraph' | 'heading' | 'list'; content: string | string[]; level?: number; ordered?: boolean }> = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let ordered = false;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push({ type: 'paragraph', content: paragraph.join(' ') });
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    blocks.push({ type: 'list', content: list, ordered });
    list = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^---+$/.test(line)) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'heading', content: heading[1].replace(/\*\*/g, ''), level: Math.min(line.match(/^#+/)?.[0].length ?? 2, 3) });
      continue;
    }

    const item = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
    if (item) {
      flushParagraph();
      const isOrdered = /^\d/.test(line);
      if (list.length && ordered !== isOrdered) flushList();
      ordered = isOrdered;
      list.push(item[1]);
      continue;
    }

    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();

  const renderInline = (text: string) => text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;
    return part;
  });

  return <div className="space-y-3 break-words">
    {blocks.map((block, index) => {
      if (block.type === 'heading') {
        const className = block.level === 1 ? 'text-base font-extrabold text-[#24171b]' : 'text-sm font-extrabold text-[#24171b]';
        return <h4 key={index} className={className}>{renderInline(block.content as string)}</h4>;
      }
      if (block.type === 'list') {
        const List = block.ordered ? 'ol' : 'ul';
        return <List key={index} className={`${block.ordered ? 'list-decimal' : 'list-disc'} space-y-1.5 pl-5`}>
          {(block.content as string[]).map((item, itemIndex) => <li key={itemIndex}>{renderInline(item)}</li>)}
        </List>;
      }
      return <p key={index}>{renderInline(block.content as string)}</p>;
    })}
  </div>;
}

export function SarahAssistant() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [messages, setMessages] = useState<ChatItem[]>([
    { role: 'assistant', content: 'Bonjour, je suis SARA. Je peux vous aider sur ARAS, les profils, les messages, les tarifs ou l’inscription.' },
  ]);

  useEffect(() => {
    let active = true;
    const refreshAvailability = async () => {
      try {
        const response = await fetch('/api/sarah/status', { cache: 'no-store' });
        const data = (await response.json()) as { enabled?: boolean };
        if (active) {
          const isEnabled = response.ok && data.enabled === true;
          setEnabled(isEnabled);
          if (!isEnabled) setOpen(false);
        }
      } catch {
        if (active) {
          setEnabled(false);
          setOpen(false);
        }
      }
    };
    void refreshAvailability();
    const interval = window.setInterval(() => void refreshAvailability(), 15_000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);

  const history = useMemo(
    () =>
      messages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
    [messages]
  );

  const sendMessage = async () => {
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    setError('');
    setMessages((prev) => [...prev, { role: 'user', content: trimmed }]);
    setInput('');
    setLoading(true);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const response = await fetch('/api/sarah', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionData.session?.access_token ? { Authorization: `Bearer ${sessionData.session.access_token}` } : {}),
        },
        body: JSON.stringify({
          message: trimmed,
          history: history.slice(-6),
        }),
      });

      const data = (await response.json()) as { answer?: string; error?: string };

      if (!response.ok) {
        setError(data.answer || data.error || 'SARA rencontre un souci temporaire.');
        return;
      }

      setError('');

      setMessages((prev) => [...prev, { role: 'assistant', content: data.answer || 'Je vous écoute.' }]);
    } catch {
      setError('Impossible de joindre SARA pour le moment.');
    } finally {
      setLoading(false);
    }
  };

  if (!enabled) return null;

  return (
    <>
      {!open && <button
        type="button"
        aria-label="Ouvrir SARA"
        onClick={() => setOpen(true)}
        className="fixed bottom-[75px] right-3 z-[60] flex items-center gap-2 rounded-full bg-[#ec3b78] px-3.5 py-2 text-xs font-extrabold text-white shadow-lg shadow-black/20 transition hover:scale-[1.02] md:bottom-5 md:right-5"
      >
        <span className="relative h-4 w-4 overflow-hidden rounded-full bg-white/20">
          <Image src="/aras-logo.jpeg" alt="ARAS" fill className="object-cover" />
        </span>
        SARA
      </button>}

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-end bg-black/30 p-4 sm:items-end sm:justify-end">
          <div className="flex h-[78vh] w-full max-w-[380px] flex-col overflow-hidden rounded-[28px] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#f1e6da] px-5 py-4">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-[.18em] text-[#ec3b78]">ARAS Assistant</p>
                <h3 className="mt-1 font-display text-2xl text-[#24171b]">SARA</h3>
              </div>
              <button onClick={() => setOpen(false)} className="rounded-full bg-[#f8f9fd] p-2 text-[#756960]">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {messages.map((message, index) => (
                <div
                  key={`${message.role}-${index}`}
                  className={`max-w-[85%] rounded-3xl px-4 py-3 text-sm leading-6 ${
                    message.role === 'assistant'
                      ? 'bg-[#f8f9fd] text-[#4f4138]'
                      : 'ml-auto bg-[#1a6b68] text-white'
                  }`}
                >
                  {message.role === 'assistant' ? renderAssistantAnswer(message.content) : message.content}
                </div>
              ))}
              {loading && (
                <div className="max-w-[85%] rounded-3xl bg-[#f8f9fd] px-4 py-3 text-sm text-[#756960]">
                  SARA réfléchit…
                </div>
              )}
              {error && (
                <div className="rounded-2xl bg-[#fbe8ec] px-4 py-3 text-sm font-bold text-[#b32d58]">
                  {error}
                </div>
              )}
            </div>

            <div className="border-t border-[#f1e6da] p-4">
              <div className="flex items-end gap-3">
                <textarea
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      void sendMessage();
                    }
                  }}
                  rows={2}
                  placeholder="Écrivez votre message..."
                  className="min-h-[54px] flex-1 resize-none rounded-[20px] border border-[#dfd2c6] bg-[#f8f9fd] px-4 py-3 text-sm outline-none focus:border-[#1a6b68]"
                />
                <button
                  onClick={() => void sendMessage()}
                  className="flex h-[54px] w-[54px] items-center justify-center rounded-[18px] bg-[#ec3b78] text-white"
                >
                  <SendHorizonal size={18} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
