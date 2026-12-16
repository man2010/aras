'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, Ban, Check, CheckCircle, Eye, Flag, Search, UserRound, X, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface AdminReportsProps {
  reports: any[];
  profiles: Record<string, any>;
  onResolveReport: (reportId: string) => void;
  onDismissReport: (reportId: string) => void;
  onSuspendProfile: (profileId: string) => void;
  onWarningSent: (reportId: string) => void;
  onReopenReport: (reportId: string) => void;
  onCompose: () => void;
  loadError?: string;
  loaded?: boolean;
}

const isPending = (report: any) => !report.resolved && report.status !== 'resolved' && report.status !== 'dismissed';
const isPhotoReport = (report: any) => `${report.type ?? ''} ${report.reason ?? ''}`.toLocaleLowerCase('fr').includes('photo');
const inputClass = 'w-full rounded-xl border border-[#e8e2e7] bg-white px-4 py-3 text-sm outline-none focus:border-[#ec3b78]';
const firstWarningTemplate = 'Bonjour, après vérification, un contenu de ton profil semble ne pas respecter les règles de la communauté ARAS. Merci de le corriger dans le délai accordé.';
const nextWarningTemplate = 'Bonjour, ton profil a déjà fait l’objet d’un avertissement. Le contenu signalé est toujours présent et ne respecte pas les règles de la communauté ARAS. Merci de le corriger dans le délai accordé. Sans correction, ton compte pourra être suspendu.';

export function AdminReports({ reports, profiles, onResolveReport, onDismissReport, onSuspendProfile, onWarningSent, onReopenReport, onCompose, loadError = '', loaded = true }: AdminReportsProps) {
  const [filter, setFilter] = useState('Tous');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const [selectedSubject, setSelectedSubject] = useState<'reported' | 'reporter'>('reported');
  const [warningMessage, setWarningMessage] = useState(firstWarningTemplate);
  const [warningLevel, setWarningLevel] = useState<'first' | 'next'>('first');
  const [correctionDeadline, setCorrectionDeadline] = useState('48 heures');
  const [photoRevealed, setPhotoRevealed] = useState(false);
  const [warningBusy, setWarningBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');

  const pending = useMemo(() => reports.filter(isPending), [reports]);
  const photoReports = pending.filter(isPhotoReport);
  const warnedThisWeek = reports.filter((report) => report.status === 'warning_sent' && Date.now() - new Date(report.resolved_at ?? report.created_at).getTime() < 7 * 86400000).length;
  const profilesConcerned = new Set(pending.map((report) => report.reported_id)).size;
  const filters = ['Tous', 'Photo non conforme', 'Faux profil', 'Comportement'];
  const filteredReports = reports.filter((report) => {
    if (filter === 'Photo non conforme' && !isPhotoReport(report)) return false;
    if (filter === 'Faux profil' && !`${report.type ?? ''} ${report.reason ?? ''}`.toLocaleLowerCase('fr').includes('profil')) return false;
    if (filter === 'Comportement' && !`${report.type ?? ''} ${report.reason ?? ''}`.toLocaleLowerCase('fr').includes('comport')) return false;
    if (!query.trim()) return true;
    const member = profiles[report.reported_id];
    return `${member?.full_name ?? ''} ${member?.city ?? ''} ${report.type ?? ''} ${report.reason ?? ''} ${report.description ?? ''}`.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr'));
  }).sort((a, b) => Number(isPending(b)) - Number(isPending(a)) || new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  const reportsForSelectedProfile = selected ? reports.filter((report) => report.reported_id === selected.reported_id) : [];
  const selectedProfile = selected ? profiles[selectedSubject === 'reported' ? selected.reported_id : selected.reporter_id] : null;
  const openReport = (report: any) => {
    setSelected(report);
    setSelectedSubject('reported');
    setActionError('');
    setActionNotice('');
    setPhotoRevealed(false);
    const hasPreviousWarning = reports.some((item) => item.reported_id === report.reported_id && item.status === 'warning_sent');
    setWarningLevel(hasPreviousWarning ? 'next' : 'first');
    setWarningMessage(hasPreviousWarning ? nextWarningTemplate : firstWarningTemplate);
  };

  const sendWarning = async () => {
    if (!selected || !warningMessage.trim()) return;
    setWarningBusy(true);
    setActionError('');
    setActionNotice('');
    const recipientId = selectedSubject === 'reporter' ? selected.reporter_id : selected.reported_id;
    const { error } = await supabase.rpc('send_moderator_announcement', {
      p_title: selectedSubject === 'reporter' ? 'Message de modération ARAS' : 'Avertissement de modération ARAS',
      p_body: selectedSubject === 'reporter' ? warningMessage.trim() : `${warningMessage.trim()}\n\nDélai accordé : ${correctionDeadline}.`,
      p_recipient_id: recipientId,
    });
    setWarningBusy(false);
    if (error) { setActionError(`L’avertissement n’a pas pu être envoyé : ${error.message}`); return; }
    if (selectedSubject === 'reporter') {
      setActionNotice('Le message de modération a été envoyé au signaleur. Le signalement d’origine reste inchangé.');
      return;
    }
    onWarningSent(selected.id);
    setSelected(null);
  };

  return <div className="space-y-6">
    {loadError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">Les signalements précédemment chargés sont conservés. Actualisation impossible : {loadError}</p>}
    <header className="space-y-2"><p className="text-xs font-extrabold uppercase tracking-[.18em] text-[#ec3b78]">Modération</p><h2 className="font-display text-4xl text-[#24171b]">Une communauté <em className="text-[#1a6b68]">sûre</em> pour tous</h2><p className="text-sm text-[#756960]">Profils signalés et photos à vérifier, du plus urgent au plus ancien.</p></header>
    <div className="flex flex-wrap items-center gap-3"><button type="button" onClick={onCompose} className="rounded-full bg-[#ec3b78] px-5 py-3 text-sm font-extrabold text-white">Envoyer un message</button><label className="relative min-w-64 flex-1 sm:max-w-sm"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9a8b82]"/><input className={`${inputClass} pl-10`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Pseudo, téléphone, e-mail…" aria-label="Rechercher un profil ou un signalement"/></label></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric title="Signalements en attente" value={loaded ? pending.length : '—'} detail="À examiner" tone="pink" icon={<Flag size={19}/>}/>
      <Metric title="Photos signalées" value={loaded ? photoReports.length : '—'} detail="Dans la file de modération" tone="green" icon={<Eye size={19}/>}/>
      <Metric title="Avertissements envoyés" value={loaded ? warnedThisWeek : '—'} detail="Sur les 7 derniers jours" tone="gold" icon={<AlertTriangle size={19}/>}/>
      <Metric title="Profils concernés" value={loaded ? profilesConcerned : '—'} detail="Signalements encore ouverts" tone="white" icon={<UserRound size={19}/>}/>
    </div>

    <section className="overflow-hidden rounded-[26px] bg-white p-5 shadow-[0_8px_30px_rgba(83,46,32,.05)] sm:p-7">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-display text-2xl">File de modération</h3><p className="mt-1 text-xs text-[#9a8b82]">Priorité aux signalements non traités, puis du plus ancien au plus récent.</p></div><div className="flex flex-wrap gap-2">{filters.map((item) => <button key={item} type="button" onClick={() => setFilter(item)} className={`rounded-full px-3 py-2 text-xs font-bold ${filter === item ? 'bg-[#24171b] text-white' : 'border border-[#e8e2e7] text-[#625852]'}`}>{item}{item === 'Tous' ? ` · ${loaded ? pending.length : '—'}` : item === 'Photo non conforme' ? ` · ${loaded ? photoReports.length : '—'}` : ''}</button>)}</div></div>
      {!loaded ? <div className="space-y-3">{[0, 1, 2].map((item) => <div key={item} className="h-16 animate-pulse rounded-xl bg-[#f3f2f6]"/> )}</div> : filteredReports.length === 0 ? <div className="py-12 text-center"><CheckCircle size={42} className="mx-auto text-[#1a6b68]"/><p className="mt-4 text-sm text-[#756960]">Aucun signalement pour ce filtre.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left"><thead className="text-[11px] font-extrabold uppercase tracking-wide text-[#756960]"><tr><th className="p-3">Membre</th><th className="p-3">Motif</th><th className="p-3">Signalements</th><th className="p-3">Statut</th><th className="p-3">Reçu</th><th className="p-3"> </th></tr></thead><tbody>{filteredReports.map((report) => { const profile = profiles[report.reported_id]; const profileReportCount = reports.filter((item) => item.reported_id === report.reported_id).length; const pendingReport = isPending(report); return <tr key={report.id} className="border-t border-[#f0e8e5] hover:bg-[#fffafd]"><td className="p-3"><div className="flex items-center gap-3"><Avatar profile={profile}/><span><span className="block text-sm font-bold">{profile?.full_name || 'Membre ARAS'}</span><span className="text-xs text-[#9a8b82]">{profile?.age ? `${profile.age} ans · ` : ''}{profile?.city || 'Ville non renseignée'}{profile?.adminPlan ? ` · ${profile.adminPlan}` : ''}</span></span></div></td><td className="p-3"><span className="block text-sm font-bold">{report.type || 'Autre'}</span><span className="text-xs text-[#9a8b82]">{report.reason || 'Motif non précisé'}</span></td><td className="p-3 text-sm">{profileReportCount}</td><td className="p-3"><StatusBadge status={report.status} pending={pendingReport}/></td><td className="p-3 text-xs text-[#756960]">{timeAgo(report.created_at)}</td><td className="p-3"><button type="button" onClick={() => openReport(report)} className="rounded-full border border-[#24171b] px-4 py-2 text-xs font-bold hover:bg-[#24171b] hover:text-white">Examiner</button></td></tr>; })}</tbody></table></div>}
      {loaded && reports.length > 0 && <p className="mt-4 text-[11px] text-[#9a8b82]">Les signalements sont regroupés par profil lors de l’examen. Aucun contenu de conversation non signalé n’est affiché.</p>}
    </section>

    {selected && <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-[#160b12]/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`Examiner le signalement de ${selectedProfile?.full_name || 'membre'}`}><div className="my-auto grid w-full max-w-6xl gap-4 lg:grid-cols-[minmax(0,1fr)_350px]">
      <div className="space-y-4"><div className="flex items-center justify-between rounded-2xl bg-white p-4"><div><button type="button" onClick={() => setSelected(null)} className="mb-2 text-xs font-bold text-[#c92e63]">‹ Retour à la file de modération</button><p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-[#ec3b78]">{selectedSubject === 'reporter' ? 'Fiche du signaleur' : 'Profil signalé'}</p><h3 className="font-display text-3xl">{selectedProfile?.full_name || 'Membre'}{selectedSubject === 'reported' ? ` · ${reportsForSelectedProfile.length} signalement(s)` : ''}</h3></div><button type="button" onClick={() => setSelected(null)} aria-label="Fermer" className="rounded-full bg-[#f5f3f7] p-3"><X size={18}/></button></div>
        {selectedSubject === 'reporter' && <button type="button" onClick={() => { setSelectedSubject('reported'); setActionError(''); setActionNotice(''); setWarningMessage(warningLevel === 'next' ? nextWarningTemplate : firstWarningTemplate); }} className="rounded-full border border-[#e8e2e7] bg-white px-4 py-2 text-xs font-bold text-[#625852] hover:border-[#ec3b78] hover:text-[#c92e63]">← Retour au profil signalé</button>}
        <section className="grid gap-4 rounded-2xl bg-white p-5 sm:grid-cols-[190px_1fr]"><div className="relative overflow-hidden rounded-2xl bg-[#f9e5ec]">{selectedProfile?.avatar_urls?.[0] ? <><img src={selectedProfile.avatar_urls[0]} alt={photoRevealed ? `Photo de ${selectedProfile.full_name}` : 'Photo de profil masquée'} className={`aspect-square w-full object-cover transition ${photoRevealed ? '' : 'blur-xl'}`}/>{!photoRevealed && <button type="button" onClick={() => setPhotoRevealed(true)} className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/50 text-sm font-bold text-[#24171b]"><Eye size={22}/>Photo masquée · cliquer pour afficher</button>}</> : <div className="flex aspect-square items-center justify-center text-[#a52858]"><UserRound size={48}/></div>}</div><div><h4 className="font-display text-xl">Informations du profil</h4><div className="mt-3 grid gap-3 text-sm sm:grid-cols-2"><Info label="Âge · genre" value={`${selectedProfile?.age ?? '—'} ans · ${selectedProfile?.gender || 'Non renseigné'}`}/><Info label="Ville · zone" value={`${selectedProfile?.city || 'Ville non renseignée'} · ${selectedProfile?.zone || 'Zone non renseignée'}`}/><Info label="Profession" value={selectedProfile?.profession || 'Non renseignée'}/><Info label="Inscription" value={selectedProfile?.created_at ? new Date(selectedProfile.created_at).toLocaleDateString('fr-FR') : '—'}/><Info label="Compte" value={selectedProfile?.is_active === false ? 'Suspendu' : 'Actif'}/><Info label="Vérification" value={selectedProfile?.is_verified ? 'Profil vérifié' : 'Non vérifié'}/><Info label="Situation familiale" value={selectedProfile?.marital_status || 'Non renseignée'}/><Info label="Taille" value={selectedProfile?.height ? `${selectedProfile.height} cm` : 'Non renseignée'}/><Info label="Religion" value={selectedProfile?.religion || 'Non renseignée'}/><Info label="Langues" value={selectedProfile?.languages?.join(', ') || 'Non renseignées'}/></div><div className="mt-4 rounded-xl bg-[#f8f9fd] p-3 text-sm leading-6 text-[#625852]"><p className="text-[10px] font-extrabold uppercase tracking-wide text-[#9a8b82]">À propos</p><p className="mt-1">{selectedProfile?.bio || 'Aucune biographie renseignée.'}</p></div>{selectedProfile?.interests?.length > 0 && <p className="mt-3 text-xs text-[#756960]"><strong>Centres d’intérêt :</strong> {selectedProfile.interests.join(' · ')}</p>}</div></section>
        {selectedProfile?.avatar_urls?.filter(Boolean).length > 1 && <section className="rounded-2xl bg-white p-5"><h4 className="mb-3 font-display text-xl">Photos du profil</h4><div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{selectedProfile.avatar_urls.filter(Boolean).map((url: string, index: number) => <img key={`${url}-${index}`} src={url} alt={photoRevealed ? `Photo ${index + 1} de ${selectedProfile.full_name}` : 'Photo de profil masquée'} className={`aspect-square w-full rounded-xl object-cover transition ${photoRevealed ? '' : 'blur-xl'}`}/>)}</div></section>}
        <section className="rounded-2xl bg-white p-5"><h4 className="mb-3 font-display text-xl">{selectedSubject === 'reporter' ? 'Signalements transmis' : 'Signalements reçus'}</h4><div className="space-y-2">{(selectedSubject === 'reporter' ? reports.filter((report) => report.reporter_id === selected.reporter_id) : reportsForSelectedProfile).map((report) => <article key={report.id} className="rounded-xl border border-[#f0e8e5] p-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-bold">{report.type || 'Autre'} · {report.reason || 'Motif non précisé'}</span><span className="text-xs text-[#9a8b82]">{timeAgo(report.created_at)} · {selectedSubject === 'reporter' ? `signalé : ${profiles[report.reported_id]?.full_name || 'Membre'}` : <button type="button" onClick={() => { setSelectedSubject('reporter'); setActionError(''); setActionNotice(''); setWarningMessage('Bonjour, merci de respecter les règles de la communauté ARAS lorsque vous transmettez un signalement.'); }} className="font-bold text-[#c92e63] underline underline-offset-2">Voir la fiche de {profiles[report.reporter_id]?.full_name || 'la personne qui a signalé'}</button>}</span></div>{report.description && <p className="mt-2 text-sm text-[#756960]">{report.description}</p>}</article>)}</div></section>
      </div>
      <aside className="h-fit space-y-4 rounded-2xl bg-white p-5"><div className="flex items-center justify-between"><h4 className="font-display text-xl">{selectedSubject === 'reporter' ? 'Décision sur le signaleur' : 'Décision'}</h4>{selectedSubject === 'reported' && <StatusBadge status={selected.status} pending={isPending(selected)}/>}</div>
        {selectedSubject === 'reported' ? <>
          {!isPending(selected) && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-900">Ce signalement a déjà été traité. Réouvre-le pour prendre une nouvelle décision.</p><button type="button" onClick={() => { onReopenReport(selected.id); setSelected(null); }} className="mt-2 text-xs font-extrabold text-[#9a5d00] underline">Réouvrir le signalement</button></div>}
          <div className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={warningLevel === 'first'} onClick={() => { setWarningLevel('first'); setWarningMessage(firstWarningTemplate); }} className={`rounded-full px-3 py-2 text-center text-[11px] font-bold transition ${warningLevel === 'first' ? 'bg-[#24171b] text-white' : 'border border-[#e8e2e7] text-[#756960] hover:border-[#c92e63] hover:text-[#c92e63]'}`}>Premier avertissement</button><button type="button" aria-pressed={warningLevel === 'next'} onClick={() => { setWarningLevel('next'); setWarningMessage(nextWarningTemplate); }} className={`rounded-full px-3 py-2 text-center text-[11px] font-bold transition ${warningLevel === 'next' ? 'bg-[#24171b] text-white' : 'border border-[#e8e2e7] text-[#756960] hover:border-[#c92e63] hover:text-[#c92e63]'}`}>Avertissement suivant</button></div>
        </> : <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">À utiliser uniquement si un abus ou un faux signalement est établi après examen.</div>}
        <label className="block text-xs font-bold">{selectedSubject === 'reporter' ? 'Message au signaleur' : 'Message envoyé au membre'}<textarea rows={6} maxLength={2000} value={warningMessage} onChange={(event) => setWarningMessage(event.target.value)} className={`${inputClass} mt-2 resize-y text-xs leading-5`}/></label>
        {selectedSubject === 'reported' && <label className="block text-xs font-bold">Délai pour corriger<select value={correctionDeadline} onChange={(event) => setCorrectionDeadline(event.target.value)} className={`${inputClass} mt-2`}><option>24 heures</option><option>48 heures</option><option>72 heures</option><option>96 heures</option><option>1 semaine</option><option>1 mois</option></select></label>}
        {actionError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-800">{actionError}</p>}{actionNotice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">{actionNotice}</p>}
        <button type="button" disabled={warningBusy || (selectedSubject === 'reported' && !isPending(selected)) || !warningMessage.trim()} onClick={() => void sendWarning()} className="w-full rounded-full bg-[#dc1764] px-4 py-3 text-sm font-extrabold text-white disabled:opacity-50">{warningBusy ? 'Envoi…' : selectedSubject === 'reporter' ? 'Envoyer un message au signaleur' : 'Envoyer l’avertissement'}</button>
        {selectedSubject === 'reported' ? <><button type="button" disabled={!isPending(selected)} onClick={() => { onResolveReport(selected.id); setSelected(null); }} className="w-full rounded-full bg-[#1a6b68] px-4 py-3 text-sm font-extrabold text-white disabled:opacity-50"><Check size={15} className="mr-2 inline"/>Profil conforme, classer</button><button type="button" disabled={!isPending(selected) || selectedProfile?.is_active === false} onClick={() => { onSuspendProfile(selected.reported_id); setSelected(null); }} className="w-full rounded-full border border-[#d8d2d8] px-4 py-3 text-sm font-bold text-[#625852] disabled:opacity-50"><Ban size={15} className="mr-2 inline"/>Suspendre le compte</button><button type="button" disabled={!isPending(selected)} onClick={() => { onDismissReport(selected.id); setSelected(null); }} className="w-full rounded-full border border-[#d8d2d8] px-4 py-3 text-sm font-bold text-[#625852] disabled:opacity-50"><XCircle size={15} className="mr-2 inline"/>Écarter le signalement</button></> : <button type="button" disabled={selectedProfile?.is_active === false} onClick={() => { onSuspendProfile(selected.reporter_id); setSelected(null); }} className="w-full rounded-full border border-[#d8d2d8] px-4 py-3 text-sm font-bold text-[#625852] disabled:opacity-50"><Ban size={15} className="mr-2 inline"/>{selectedProfile?.is_active === false ? 'Compte déjà suspendu' : 'Suspendre le compte du signaleur'}</button>}
        <p className="text-[10px] leading-4 text-[#9a8b82]">{selectedSubject === 'reporter' ? 'Les actions sur le signaleur ne changent pas le statut du signalement examiné.' : 'La décision met à jour le signalement. L’avertissement est envoyé dans les notifications du membre.'}</p>
      </aside>
    </div></div>}
  </div>;
}

function Metric({ title, value, detail, tone, icon }: { title: string; value: number | string; detail: string; tone: 'pink' | 'green' | 'gold' | 'white'; icon: React.ReactNode }) {
  const tones = { pink: 'bg-[#fbe5ed] text-[#24171b]', green: 'bg-[#e2f0e9] text-[#24171b]', gold: 'bg-[#fff0dc] text-[#24171b]', white: 'bg-white text-[#24171b]' };
  return <div className={`rounded-2xl p-5 shadow-sm ${tones[tone]}`}><div className="flex items-center justify-between"><p className="text-xs font-semibold text-[#756960]">{title}</p><span className="text-[#c92e63]">{icon}</span></div><p className="mt-3 font-display text-3xl">{value}</p><p className="mt-1 text-[11px] text-[#756960]">{detail}</p></div>;
}

function Avatar({ profile }: { profile: any }) { return <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#f9e5ec] text-sm font-bold text-[#c92e63]">{profile?.avatar_urls?.[0] ? <img src={profile.avatar_urls[0]} alt="" className="h-full w-full object-cover"/> : profile?.full_name?.charAt(0)?.toUpperCase() || <UserRound size={16}/>}</span>; }
function StatusBadge({ status, pending }: { status: string; pending: boolean }) { return <span className={`rounded-full px-3 py-1 text-[10px] font-extrabold ${pending ? 'bg-[#fbe5ed] text-[#b5245b]' : status === 'warning_sent' ? 'bg-[#fff0dc] text-[#8c5d12]' : 'bg-[#e2f0e9] text-[#1a6b68]'}`}>{pending ? 'Nouveau' : status === 'warning_sent' ? 'Avertissement' : status === 'dismissed' ? 'Écarté' : 'Traité'}</span>; }
function Info({ label, value }: { label: string; value: string }) { return <div><p className="text-[10px] uppercase tracking-wide text-[#9a8b82]">{label}</p><p className="mt-1 text-sm font-semibold">{value}</p></div>; }
function timeAgo(value: string) { const delta = Math.max(0, Date.now() - new Date(value).getTime()); const hours = Math.floor(delta / 3600000); if (hours < 1) return 'à l’instant'; if (hours < 24) return `il y a ${hours} h`; const days = Math.floor(hours / 24); return days === 1 ? 'hier' : `il y a ${days} j`; }
