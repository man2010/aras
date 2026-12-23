'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, Check, ChevronLeft, ChevronRight, Clock3, LoaderCircle, Mail, Phone, Search, ShieldAlert, Trash2, UserRound, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';

type Account = {
  user_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  is_active: boolean;
  is_temporarily_deactivated: boolean;
  admin_suspended_until: string | null;
  admin_suspension_reason: string | null;
  admin_deletion_pending: boolean;
  deletion_purge_after: string | null;
  created_at: string;
};

type AccountAction = 'block' | 'unblock' | 'suspend' | 'unsuspend' | 'delete' | 'restore_delete';
type DialogState = { account: Account; action: AccountAction } | null;
const PAGE_SIZE = 25;

const statusLabels: Record<string, string> = {
  all: 'Tous les comptes', active: 'Actifs', blocked: 'Bloqués', suspended: 'Suspendus', pending_deletion: 'Suppression programmée',
};

async function readApiResponse(response: Response) {
  const body = await response.text();
  if (!body) throw new Error(`Le serveur a interrompu la requête (HTTP ${response.status}). Réessayez pour reprendre la suppression.`);
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    throw new Error(`La réponse du serveur est illisible (HTTP ${response.status}). Réessayez pour reprendre la suppression.`);
  }
}

function accountStatus(account: Account) {
  if (account.admin_deletion_pending) return { label: 'Suppression programmée', classes: 'bg-orange-50 text-orange-800 ring-orange-200 dark:bg-orange-400/10 dark:text-orange-200 dark:ring-orange-300/20' };
  if (!account.is_active) return { label: 'Bloqué', classes: 'bg-red-50 text-red-800 ring-red-200 dark:bg-red-400/10 dark:text-red-200 dark:ring-red-300/20' };
  if (account.admin_suspended_until && new Date(account.admin_suspended_until).getTime() > Date.now()) return { label: 'Suspendu temporairement', classes: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-400/10 dark:text-amber-200 dark:ring-amber-300/20' };
  if (account.admin_suspended_until) return { label: 'Suspension terminée', classes: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-200 dark:ring-emerald-300/20' };
  if (account.is_temporarily_deactivated) return { label: 'Désactivé par le membre', classes: 'bg-stone-100 text-stone-700 ring-stone-200 dark:bg-white/10 dark:text-white/70 dark:ring-white/10' };
  return { label: 'Actif', classes: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-200 dark:ring-emerald-300/20' };
}

export function AdminAccountManagement({ active }: { active: boolean }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [working, setWorking] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [dialog, setDialog] = useState<DialogState>(null);
  const [durationHours, setDurationHours] = useState(168);
  const [reason, setReason] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Session administrateur expirée. Reconnectez-vous.');
      const params = new URLSearchParams({ search, status, page: String(page) });
      const response = await fetch(`/api/admin/accounts?${params}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      const result = await readApiResponse(response);
      if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'Impossible de charger les comptes.');
      const nextTotal = Number(result.total ?? 0);
      const nextLastPage = Math.max(1, Math.ceil(nextTotal / PAGE_SIZE));
      if (page > nextLastPage) {
        setTotal(nextTotal);
        setPage(nextLastPage);
        return;
      }
      setAccounts((result.accounts ?? []) as Account[]);
      setTotal(nextTotal);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Impossible de charger les comptes.');
    } finally {
      setLoading(false);
    }
  }, [search, status, page]);

  useEffect(() => { if (active) void loadAccounts(); }, [active, loadAccounts]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeLabel = useMemo(() => total === 0 ? 'Aucun compte' : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} sur ${total}`, [page, total]);

  const runAction = async () => {
    if (!dialog) return;
    setWorking(true);
    setLoadError('');
    setSuccessMessage('');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Session administrateur expirée. Reconnectez-vous.');
      const response = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: dialog.account.user_id, action: dialog.action, durationHours, reason }),
        cache: 'no-store',
      });
      const result = await readApiResponse(response);
      if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'L’action n’a pas abouti.');
      setDialog(null);
      setReason('');
      await loadAccounts();
      if (dialog.action === 'delete') setSuccessMessage(`Suppression programmée. Le compte est verrouillé et pourra être restauré pendant 24 heures${typeof result.purgeAfter === 'string' ? `, jusqu’au ${new Date(result.purgeAfter).toLocaleString('fr-FR')}` : ''}.`);
      if (dialog.action === 'restore_delete') setSuccessMessage('Compte restauré. La suppression définitive a été annulée.');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'L’action n’a pas abouti.');
    } finally {
      setWorking(false);
    }
  };

  const dialogTitle = dialog?.action === 'delete' ? 'Programmer la suppression'
    : dialog?.action === 'restore_delete' ? 'Restaurer le compte'
    : dialog?.action === 'suspend' ? 'Suspendre temporairement'
      : dialog?.action === 'unsuspend' ? 'Lever la suspension'
        : dialog?.action === 'block' ? 'Bloquer ce compte' : 'Débloquer ce compte';

  return (
    <section className="space-y-5 text-[#241c18] dark:text-white">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[.2em] text-[#ec3b78]">Administration · Accès et données</p>
          <h1 className="mt-2 font-serif text-3xl sm:text-4xl">Gestion des comptes</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#81766f] dark:text-white/60">Bloquez l’accès, appliquez une suspension limitée dans le temps ou effacez définitivement les données d’un membre.</p>
        </div>
        <button type="button" onClick={() => void loadAccounts()} disabled={loading} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#e6ded9] bg-white px-4 text-sm font-bold text-[#51463f] transition hover:border-[#ec3b78]/40 hover:text-[#d52d69] disabled:opacity-60 dark:border-white/10 dark:bg-white/5 dark:text-white">
          {loading ? <LoaderCircle size={17} className="animate-spin" /> : <Check size={17} />} Actualiser
        </button>
      </header>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_240px]">
        <label className="relative block">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#998d85]" />
          <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Nom, e-mail ou téléphone" className="h-12 w-full rounded-2xl border border-[#e7ded8] bg-white pl-11 pr-4 text-sm outline-none transition placeholder:text-[#a99e97] focus:border-[#ec3b78] focus:ring-4 focus:ring-[#ec3b78]/10 dark:border-white/10 dark:bg-[#1c1b21] dark:text-white" />
        </label>
        <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className="h-12 rounded-2xl border border-[#e7ded8] bg-white px-4 text-sm font-semibold outline-none focus:border-[#ec3b78] dark:border-white/10 dark:bg-[#1c1b21] dark:text-white">
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      <div className="overflow-hidden rounded-3xl border border-black/[.04] bg-white shadow-[0_10px_32px_rgba(35,30,40,.05)] dark:border-white/10 dark:bg-[#1c1b21]">
        <div className="flex items-center justify-between border-b border-[#eee9e5] px-5 py-4 dark:border-white/10">
          <div><h2 className="font-bold">Comptes utilisateurs</h2><p className="mt-1 text-xs text-[#8d8179] dark:text-white/55">Recherche active sur le nom, l’adresse e-mail et le téléphone</p></div>
          <span className="hidden rounded-full bg-[#f8f4f1] px-3 py-1.5 text-xs font-bold text-[#756960] dark:bg-white/10 dark:text-white/70 sm:inline-flex">{rangeLabel}</span>
        </div>

        {loadError && <div role="alert" className="mx-4 mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 dark:border-red-300/20 dark:bg-red-400/10 dark:text-red-200">{loadError}</div>}
        {successMessage && <div role="status" className="mx-4 mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-300/20 dark:bg-emerald-400/10 dark:text-emerald-100">{successMessage}</div>}

        {loading && accounts.length === 0 ? <div className="flex items-center justify-center gap-3 py-16 text-sm font-semibold text-[#8d8179]"><LoaderCircle size={20} className="animate-spin" />Chargement des comptes…</div>
          : accounts.length === 0 ? <div className="px-5 py-16 text-center"><UserRound size={28} className="mx-auto text-[#b8aaa1]" /><p className="mt-3 font-bold">Aucun compte trouvé</p><p className="mt-1 text-sm text-[#8d8179]">Modifiez la recherche ou le filtre de statut.</p></div>
            : <div className="divide-y divide-[#eee9e5] dark:divide-white/10">{accounts.map((account) => {
              const badge = accountStatus(account);
              const suspended = Boolean(account.admin_suspended_until && new Date(account.admin_suspended_until).getTime() > Date.now());
              const hasSuspensionRecord = Boolean(account.admin_suspended_until);
              const deletionRestorable = Boolean(account.deletion_purge_after && new Date(account.deletion_purge_after).getTime() > Date.now());
              return <article key={account.user_id} className="grid gap-4 px-4 py-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="truncate text-base font-extrabold">{account.full_name || 'Profil à compléter'}</h3>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ring-1 ${badge.classes}`}>{badge.label}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#82766f] dark:text-white/60">
                    {account.email && <span className="inline-flex min-w-0 items-center gap-1.5"><Mail size={13} className="shrink-0" /><span className="break-all">{account.email}</span></span>}
                    {account.phone && <span className="inline-flex items-center gap-1.5"><Phone size={13} />{account.phone}</span>}
                    <span>Inscrit le {new Date(account.created_at).toLocaleDateString('fr-FR')}</span>
                  </div>
                  {suspended && <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200"><Clock3 size={13} />Fin de suspension : {new Date(account.admin_suspended_until!).toLocaleString('fr-FR')}{account.admin_suspension_reason ? ` · ${account.admin_suspension_reason}` : ''}</p>}
                  {account.admin_deletion_pending && <p className="mt-2 text-xs font-semibold text-orange-800 dark:text-orange-200">Suppression définitive prévue le {account.deletion_purge_after ? new Date(account.deletion_purge_after).toLocaleString('fr-FR') : 'délai à vérifier'}.</p>}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:justify-end">
                  {account.admin_deletion_pending ? deletionRestorable ? <button type="button" onClick={() => setDialog({ account, action: 'restore_delete' })} className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 text-xs font-extrabold text-emerald-800 transition hover:bg-emerald-50 dark:border-emerald-300/20 dark:bg-white/5 dark:text-emerald-200"><Check size={15} />Annuler et restaurer</button> : <span className="col-span-2 px-2 text-center text-xs font-bold text-orange-800 dark:text-orange-200">Finalisation automatique en cours</span> : <>
                    {account.is_active ? <>
                      <button type="button" onClick={() => setDialog({ account, action: 'block' })} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-3 text-xs font-extrabold text-red-700 transition hover:bg-red-50 dark:border-red-300/20 dark:bg-white/5 dark:text-red-200"><Ban size={15} />Bloquer</button>
                      {!hasSuspensionRecord && <button type="button" onClick={() => { setDurationHours(168); setReason(''); setDialog({ account, action: 'suspend' }); }} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-amber-200 bg-white px-3 text-xs font-extrabold text-amber-800 transition hover:bg-amber-50 dark:border-amber-300/20 dark:bg-white/5 dark:text-amber-200"><Clock3 size={15} />Suspendre</button>}
                      {hasSuspensionRecord && <button type="button" onClick={() => setDialog({ account, action: 'unsuspend' })} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 text-xs font-extrabold text-emerald-800 transition hover:bg-emerald-50 dark:border-emerald-300/20 dark:bg-white/5 dark:text-emerald-200"><Check size={15} />Lever suspension</button>}
                    </> : <button type="button" onClick={() => setDialog({ account, action: 'unblock' })} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 text-xs font-extrabold text-emerald-800 transition hover:bg-emerald-50 dark:border-emerald-300/20 dark:bg-white/5 dark:text-emerald-200"><Check size={15} />Débloquer</button>}
                    <button type="button" onClick={() => setDialog({ account, action: 'delete' })} className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#e7ded8] bg-[#faf8f6] px-3 text-xs font-extrabold text-[#63574f] transition hover:border-red-200 hover:bg-red-50 hover:text-red-800 dark:border-white/10 dark:bg-white/5 dark:text-white/70 dark:hover:border-red-300/20 dark:hover:bg-red-400/10 dark:hover:text-red-200 sm:col-span-1"><Trash2 size={15} />Supprimer</button>
                  </>}
                </div>
              </article>;
            })}</div>}

        <footer className="flex flex-col gap-3 border-t border-[#eee9e5] px-4 py-4 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <span className="text-xs font-semibold text-[#81766f] dark:text-white/55">{rangeLabel}</span>
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))} className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#e7ded8] px-3 text-xs font-bold disabled:opacity-40 dark:border-white/10"><ChevronLeft size={15} />Précédent</button>
            <span className="px-2 text-xs font-bold text-[#81766f] dark:text-white/60">{page} / {totalPages}</span>
            <button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((value) => Math.min(totalPages, value + 1))} className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#e7ded8] px-3 text-xs font-bold disabled:opacity-40 dark:border-white/10">Suivant<ChevronRight size={15} /></button>
          </div>
        </footer>
      </div>

      {dialog && <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/45 p-3 sm:items-center sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !working) setDialog(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="account-action-title" className="max-h-[min(92dvh,780px)] w-full max-w-lg overflow-y-auto rounded-[28px] bg-white p-5 shadow-[0_28px_100px_rgba(0,0,0,.28)] dark:bg-[#211f27] sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div><p className="text-xs font-black uppercase tracking-[.18em] text-[#ec3b78]">{dialog.action === 'delete' ? 'Délai de sécurité · 24 h' : 'Contrôle du compte'}</p><h2 id="account-action-title" className="mt-2 font-serif text-2xl">{dialogTitle}</h2></div>
            <button type="button" aria-label="Fermer" disabled={working} onClick={() => setDialog(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f5f2ef] text-[#766b64] hover:bg-[#eee8e4] disabled:opacity-50 dark:bg-white/10 dark:text-white"><X size={18} /></button>
          </div>
          <p className="mt-4 text-sm font-bold">{dialog.account.full_name || 'Profil à compléter'}</p>
          <p className="mt-1 break-all text-xs text-[#81766f] dark:text-white/55">{dialog.account.email || dialog.account.phone || dialog.account.user_id}</p>

          {dialog.action === 'suspend' ? <div className="mt-5 space-y-4">
            <label className="block text-sm font-bold">Durée de suspension<select value={durationHours} onChange={(event) => setDurationHours(Number(event.target.value))} className="mt-2 h-12 w-full rounded-xl border border-[#e7ded8] bg-white px-3 text-sm outline-none focus:border-[#ec3b78] dark:border-white/10 dark:bg-[#17161b] dark:text-white"><option value={24}>24 heures</option><option value={168}>7 jours</option><option value={720}>30 jours</option></select></label>
            <label className="block text-sm font-bold">Motif <span className="font-normal text-[#8d8179]">(facultatif)</span><textarea value={reason} onChange={(event) => setReason(event.target.value.slice(0, 500))} rows={3} maxLength={500} placeholder="Motif interne de la suspension" className="mt-2 w-full resize-y rounded-xl border border-[#e7ded8] bg-white p-3 text-sm outline-none focus:border-[#ec3b78] dark:border-white/10 dark:bg-[#17161b] dark:text-white" /></label>
            <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:bg-amber-400/10 dark:text-amber-100">La personne sera déconnectée et ne pourra pas se reconnecter pendant cette durée. Son réglage personnel de désactivation sera rétabli à la fin.</p>
          </div> : dialog.action === 'delete' ? <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950 dark:border-amber-300/20 dark:bg-amber-400/10 dark:text-amber-100">
            <p className="font-extrabold">Le compte sera verrouillé immédiatement.</p><p className="mt-1">Tu auras 24 heures pour l’annuler et le restaurer. Passé ce délai, la suppression définitive de ses données et fichiers commencera automatiquement.</p>
          </div> : dialog.action === 'restore_delete' ? <div className="mt-5 rounded-2xl bg-emerald-50 p-4 text-sm leading-6 text-emerald-950 dark:bg-emerald-400/10 dark:text-emerald-100">
            <p className="font-extrabold">La suppression en attente sera annulée.</p><p className="mt-1">Le compte retrouvera son état précédent et pourra à nouveau se connecter si son état antérieur le permet.</p>
          </div> : <p className="mt-5 rounded-2xl bg-[#f7f4f1] p-4 text-sm leading-6 text-[#62574f] dark:bg-white/5 dark:text-white/70">{dialog.action === 'block' ? 'La connexion sera bloquée jusqu’à ce qu’un administrateur débloque le compte.' : dialog.action === 'unblock' ? 'Le compte pourra à nouveau se connecter à ARAS.' : 'La suspension administrative sera levée immédiatement.'}</p>}

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button type="button" disabled={working} onClick={() => setDialog(null)} className="h-12 rounded-xl border border-[#e7ded8] bg-white px-4 text-sm font-extrabold text-[#63574f] transition hover:bg-[#faf8f6] disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:text-white">Annuler</button>
            <button type="button" disabled={working} onClick={() => void runAction()} className={`inline-flex h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold text-white transition disabled:opacity-60 ${dialog.action === 'delete' ? 'bg-[#be285d] hover:bg-[#a91e50]' : dialog.action === 'suspend' || dialog.action === 'block' ? 'bg-[#ec3b78] hover:bg-[#d72d69]' : 'bg-[#187c63] hover:bg-[#12674f]'}`}>
              {working ? <LoaderCircle size={17} className="animate-spin" /> : dialog.action === 'delete' ? <Trash2 size={16} /> : dialog.action === 'suspend' ? <Clock3 size={16} /> : dialog.action === 'block' ? <ShieldAlert size={16} /> : <Check size={16} />}
              {working ? 'Traitement…' : dialog.action === 'delete' ? 'Programmer' : dialog.action === 'restore_delete' ? 'Restaurer' : dialog.action === 'suspend' ? 'Suspendre' : dialog.action === 'block' ? 'Bloquer' : dialog.action === 'unblock' ? 'Débloquer' : 'Lever'}
            </button>
          </div>
        </section>
      </div>}
    </section>
  );
}
