'use client';

import { useEffect, useState } from 'react';
import { MessageSquare, Search, Filter, Eye, Download, Archive } from 'lucide-react';
import { AdminMessageComposer } from './admin-message-composer';

interface AdminMessagesProps {
  messages: any[];
  deletedMessages: any[];
  deletedMessageCount: number;
  deletedMessagePage: number;
  deletedMessageTotalPages: number;
  onDeletedMessagePageChange: (page: number) => void;
  deletedMessageLoadError?: string;
  profiles: Record<string, any>;
  totalMessages: number;
  readMessages: number;
  conversationCount: number;
  currentPage: number;
  totalPages: number;
  conversations: string[];
  onPageChange: (page: number) => void;
  onFiltersChange: (search: string, conversationId: string) => void;
  active?: boolean;
  loadError?: string;
  loaded?: boolean;
}

export function AdminMessages({ messages, deletedMessages, deletedMessageCount, deletedMessagePage, deletedMessageTotalPages, onDeletedMessagePageChange, deletedMessageLoadError = '', profiles, totalMessages, readMessages, conversationCount, currentPage, totalPages, conversations, onPageChange, onFiltersChange, active = true, loadError = '', loaded = true }: AdminMessagesProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterConversation, setFilterConversation] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => onFiltersChange(searchTerm, filterConversation), 300);
    return () => window.clearTimeout(timer);
  }, [searchTerm, filterConversation, onFiltersChange]);

  const handleExport = () => {
    const csv = [
      ['ID', 'Expéditeur', 'Conversation', 'Contenu', 'Lu', 'Date'].join(','),
      ...messages.map(m => [
        String(m.id ?? '').slice(0, 8),
        profiles[m.sender_id]?.full_name || 'Inconnu',
        String(m.match_id ?? 'sans-conversation').slice(0, 8),
        `"${String(m.content ?? '').replace(/"/g, '""')}"`,
        m.is_read ? 'Oui' : 'Non',
        new Date(m.created_at).toLocaleString('fr-FR'),
      ].join(','))
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'messages_aras.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <AdminMessageComposer active={active} />
      {loadError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Les messages précédemment chargés sont conservés. Actualisation impossible : {loadError}</p>}
      {/* Filters */}
      <div className="rounded-[22px] bg-white p-4 shadow-[0_8px_30px_rgba(83,46,32,.05)]">
        <div className="flex flex-wrap gap-4">
          <div className="flex-1 min-w-[200px]">
            <div className="relative">
              <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9a8b82]" />
              <input
                type="text"
                placeholder="Rechercher dans les messages..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full rounded-xl border border-[#dfd2c6] bg-[#f8f9fd] pl-10 pr-4 py-2.5 text-sm outline-none focus:border-[#ec3b78]"
              />
            </div>
          </div>
          <select
            value={filterConversation}
            onChange={(e) => setFilterConversation(e.target.value)}
            className="rounded-xl border border-[#dfd2c6] bg-[#f8f9fd] px-4 py-2.5 text-sm outline-none focus:border-[#ec3b78]"
          >
            <option value="">Toutes les conversations</option>
          {conversations.map((convId) => (
              <option key={convId} value={convId}>Conversation {convId.slice(0, 8)}</option>
            ))}
          </select>
          <button
            onClick={handleExport}
            className="flex items-center gap-2 rounded-full bg-[#1a6b68] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#125552]"
          >
            <Download size={14} /> Exporter la page
          </button>
        </div>
      </div>

      {/* Messages Stats */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-[22px] bg-white p-4 shadow-[0_8px_30px_rgba(83,46,32,.05)]">
          <MessageSquare size={20} className="text-[#ec3b78]" />
          <p className="mt-2 font-display text-2xl font-semibold">{loaded ? totalMessages.toLocaleString('fr-FR') : '—'}</p>
          <p className="text-xs font-bold uppercase text-[#9a8b82]">Total messages</p>
        </div>
        <div className="rounded-[22px] bg-white p-4 shadow-[0_8px_30px_rgba(83,46,32,.05)]">
          <Eye size={20} className="text-[#1a6b68]" />
          <p className="mt-2 font-display text-2xl font-semibold">{loaded ? readMessages.toLocaleString('fr-FR') : '—'}</p>
          <p className="text-xs font-bold uppercase text-[#9a8b82]">Messages lus</p>
        </div>
        <div className="rounded-[22px] bg-white p-4 shadow-[0_8px_30px_rgba(83,46,32,.05)]">
          <MessageSquare size={20} className="text-[#d89b52]" />
          <p className="mt-2 font-display text-2xl font-semibold">{loaded ? conversationCount.toLocaleString('fr-FR') : '—'}</p>
          <p className="text-xs font-bold uppercase text-[#9a8b82]">Conversations</p>
        </div>
      </div>

      {/* Messages List */}
      <div className="rounded-[26px] bg-white p-6 shadow-[0_8px_30px_rgba(83,46,32,.05)]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-2xl">Messages</h2>
          <p className="text-sm text-[#756960]">{loaded ? `${totalMessages.toLocaleString('fr-FR')} message(s) correspondant aux filtres` : 'Chargement…'}</p>
        </div>

        {!loaded ? (loadError ? <p className="py-8 text-center text-sm text-[#756960]">Les messages n’ont pas encore pu être chargés.</p> : <div className="space-y-3 py-5">{[0, 1, 2].map((item) => <div key={item} className="h-16 animate-pulse rounded-xl bg-[#f3f2f6]" />)}</div>) : messages.length === 0 ? (
          <div className="py-12 text-center">
            <MessageSquare size={48} className="mx-auto text-[#dfd2c6]" />
            <p className="mt-4 text-sm text-[#756960]">Aucun message pour le moment.</p>
          </div>
        ) : (
          <div className="space-y-3 max-h-[600px] overflow-y-auto">
            {messages.map((message) => {
              const sender = profiles[message.sender_id];
              return (
                <div key={message.id} className="rounded-xl border border-[#f3e9dc] p-4 transition hover:bg-[#f8f9fd]">
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        {sender && (
                          <img src={sender.avatar_urls?.[0]} alt="" className="h-8 w-8 rounded-full object-cover" />
                        )}
                        <div>
                          <p className="text-sm font-bold text-[#241c18]">
                            {sender?.full_name || 'Utilisateur inconnu'}
                          </p>
                          <p className="text-xs text-[#9a8b82]">
                            Conversation {typeof message.match_id === 'string' ? message.match_id.slice(0, 8) : 'sans identifiant'}
                          </p>
                        </div>
                      </div>
                      <p className="text-sm text-[#756960]">{message.content || 'Message vide'}</p>
                      <div className="mt-2 flex items-center gap-4 text-xs text-[#9a8b82]">
                        <span>{new Date(message.created_at).toLocaleString('fr-FR')}</span>
                        {message.is_read && (
                          <span className="flex items-center gap-1 text-[#1a6b68]">
                            <Eye size={12} /> Lu
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {totalMessages > 0 && (
          <div className="mt-5 flex items-center justify-between border-t border-[#f3e9dc] pt-4">
            <p className="text-sm text-[#756960]">Page {currentPage} sur {totalPages}</p>
            <div className="flex gap-2">
              <button
                onClick={() => onPageChange(Math.max(1, currentPage - 1))}
                disabled={currentPage === 1}
                className="rounded-full border border-[#dfd2c6] px-4 py-2 text-sm font-semibold text-[#756960] disabled:cursor-not-allowed disabled:opacity-40"
              >Précédent</button>
              <button
                onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
                disabled={currentPage >= totalPages}
                className="rounded-full border border-[#dfd2c6] px-4 py-2 text-sm font-semibold text-[#756960] disabled:cursor-not-allowed disabled:opacity-40"
              >Suivant</button>
            </div>
          </div>
        )}
      </div>

      <section className="rounded-[26px] border border-[#f0dfe5] bg-white p-5 shadow-[0_8px_30px_rgba(83,46,32,.05)] sm:p-6">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#fce8ef] text-[#c92e63]"><Archive size={18}/></span><div><h2 className="font-display text-xl">Messages supprimés</h2><p className="text-xs text-[#756960]">Archive administrative · {deletedMessageCount.toLocaleString('fr-FR')} action(s)</p></div></div>
          {deletedMessageCount > 0 && <p className="text-xs text-[#756960]">Page {deletedMessagePage} sur {deletedMessageTotalPages}</p>}
        </header>
        {deletedMessageLoadError ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Impossible de charger l’archive : {deletedMessageLoadError}</p> : deletedMessages.length === 0 ? <p className="rounded-2xl bg-[#f8f9fd] p-6 text-center text-sm text-[#756960]">Aucun message supprimé.</p> : <div className="space-y-3">
          {deletedMessages.map((message) => <article key={message.id} className="rounded-2xl border border-[#f0e8e4] bg-[#fffdfd] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-extrabold text-[#332b29]">{message.sender_name || profiles[message.sender_id]?.full_name || 'Compte supprimé'}</p><p className="mt-0.5 text-xs text-[#8d817b]">Destinataire : {message.receiver_name || profiles[message.receiver_id]?.full_name || 'Compte supprimé'} · Conversation {String(message.match_id ?? '').slice(0, 8) || '—'}</p></div><span className={'rounded-full px-3 py-1 text-[10px] font-extrabold ' + (message.deletion_scope === 'everyone' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900')}>{message.deletion_scope === 'everyone' ? 'Supprimé pour tout le monde' : 'Supprimé pour une seule personne'}</span></div>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#493f3b]">{message.original_content}</p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-[#f0e8e4] pt-3 text-[11px] text-[#8d817b]"><span>Envoyé le {new Date(message.sent_at).toLocaleString('fr-FR')}</span><span>Supprimé le {new Date(message.deleted_at).toLocaleString('fr-FR')}</span><span>Action par {profiles[message.deleted_by]?.full_name || (message.deleted_by === message.sender_id ? message.sender_name : message.deleted_by === message.receiver_id ? message.receiver_name : null) || 'Compte supprimé'}</span></div>
          </article>)}
        </div>}
        {deletedMessageCount > 0 && <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => onDeletedMessagePageChange(Math.max(1, deletedMessagePage - 1))} disabled={deletedMessagePage === 1} className="rounded-full border border-[#dfd2c6] px-4 py-2 text-sm font-semibold text-[#756960] disabled:opacity-40">Précédent</button><button type="button" onClick={() => onDeletedMessagePageChange(Math.min(deletedMessageTotalPages, deletedMessagePage + 1))} disabled={deletedMessagePage >= deletedMessageTotalPages} className="rounded-full border border-[#dfd2c6] px-4 py-2 text-sm font-semibold text-[#756960] disabled:opacity-40">Suivant</button></div>}
      </section>
    </div>
  );
}

