import type { Metadata } from 'next';
import Link from 'next/link';
import { Building2, FileText, Mail, MapPin, Phone, Server, ShieldCheck } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Mentions légales',
  description: 'Informations sur l’éditeur, l’hébergement et la propriété intellectuelle du service ARAS.',
};

const legalDetails = [
  ['Service', 'ARAS, application web de rencontres à visée matrimoniale'],
  ['Entreprise', 'ARAS GROUP, entreprise individuelle de droit sénégalais'],
  ['Exploitante', 'Ndeye Sylla'],
  ['Siège', 'Dakar, Sénégal'],
  ['NINEA', '013272844'],
  ['RCCM', 'SN DKR 2026 A 29896'],
];

export default function MentionsLegalesPage() {
  return (
    <main className="min-h-screen bg-[#f8f9fd] px-5 pb-24 pt-[105px] lg:px-8 lg:pt-[130px]">
      <div className="mx-auto max-w-[1120px]">
        <header className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#fbe8ec] text-[#ec3b78]"><Building2 size={27} /></div>
          <p className="mt-6 text-xs font-extrabold uppercase tracking-[.22em] text-[#ec3b78]">Informations légales</p>
          <h1 className="mt-4 font-display text-4xl tracking-[-.045em] text-[#241c18] sm:text-6xl">Mentions <span className="italic text-[#1a6b68]">légales</span></h1>
          <p className="mx-auto mt-5 max-w-[720px] text-[15px] leading-7 text-[#756960] sm:text-base">Les informations relatives à l’éditeur et à l’hébergement du site aras.sn.</p>
        </header>

        <div className="mt-12 flex flex-wrap justify-center gap-3 text-sm">
          <Link href="/cgu" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#dfd2c6] bg-white px-4 font-bold text-[#625852] transition hover:border-[#ec3b78] hover:text-[#ec3b78]"><FileText size={16} /> CGU / CGV</Link>
          <Link href="/politique-confidentialite" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#dfd2c6] bg-white px-4 font-bold text-[#625852] transition hover:border-[#1a6b68] hover:text-[#1a6b68]"><ShieldCheck size={16} /> Politique de confidentialité</Link>
        </div>

        <article className="mx-auto mt-10 max-w-[900px] space-y-6">
          <section className="rounded-2xl border border-[#eadfd5] bg-white p-6 shadow-[0_6px_22px_rgba(83,46,32,.05)] sm:p-8">
            <h2 className="font-display text-2xl text-[#241c18] sm:text-3xl">Éditeur du service</h2>
            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              {legalDetails.map(([label, value]) => <div key={label} className="rounded-xl bg-[#f8f9fd] p-4"><dt className="text-xs font-extrabold uppercase tracking-wide text-[#9a8b82]">{label}</dt><dd className="mt-1 break-words text-sm font-semibold text-[#342a31]">{value}</dd></div>)}
              <div className="rounded-xl bg-[#f8f9fd] p-4"><dt className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-[#9a8b82]"><Phone size={14} /> Téléphone</dt><dd className="mt-1 text-sm font-semibold text-[#342a31]"><a href="tel:+221782403305" className="hover:text-[#ec3b78]">+221 78 240 33 05</a></dd></div>
              <div className="rounded-xl bg-[#f8f9fd] p-4"><dt className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-[#9a8b82]"><Mail size={14} /> E-mail</dt><dd className="mt-1 text-sm font-semibold text-[#342a31]"><a href="mailto:contact@aras.sn" className="break-all hover:text-[#ec3b78]">contact@aras.sn</a></dd></div>
            </dl>
          </section>

          <section className="rounded-2xl border border-[#eadfd5] bg-white p-6 shadow-[0_6px_22px_rgba(83,46,32,.05)] sm:p-8">
            <h2 className="flex items-center gap-3 font-display text-2xl text-[#241c18] sm:text-3xl"><Server className="shrink-0 text-[#1a6b68]" size={24} /> Hébergement</h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-[#f8f9fd] p-4"><p className="text-xs font-extrabold uppercase tracking-wide text-[#9a8b82]">Site web</p><p className="mt-2 text-sm font-semibold text-[#342a31]">OVH SAS</p><p className="mt-1 text-sm leading-6 text-[#756960]">2 rue Kellermann<br />59100 Roubaix, France</p></div>
              <div className="rounded-xl bg-[#f8f9fd] p-4"><p className="text-xs font-extrabold uppercase tracking-wide text-[#9a8b82]">Base de données et photos</p><p className="mt-2 text-sm font-semibold text-[#342a31]">Supabase, Inc.</p><p className="mt-1 text-sm text-[#756960]">États-Unis</p></div>
            </div>
          </section>

          <section className="rounded-2xl border border-[#eadfd5] bg-white p-6 shadow-[0_6px_22px_rgba(83,46,32,.05)] sm:p-8">
            <h2 className="font-display text-2xl text-[#241c18] sm:text-3xl">Propriété intellectuelle</h2>
            <p className="mt-4 text-sm leading-7 text-[#756960] sm:text-[15px]">La marque ARAS, son logo, l’interface, les textes, les visuels, les bases de données et les logiciels sont la propriété d’ARAS GROUP. Toute reproduction, modification ou diffusion sans autorisation écrite est interdite. Les contenus publiés par les membres restent leur propriété, selon les conditions prévues dans les <Link href="/cgu#propriete" className="font-bold text-[#ec3b78] underline-offset-2 hover:underline">conditions générales</Link>.</p>
          </section>

          <section className="rounded-2xl border border-[#eadfd5] bg-white p-6 shadow-[0_6px_22px_rgba(83,46,32,.05)] sm:p-8">
            <h2 className="flex items-center gap-3 font-display text-2xl text-[#241c18] sm:text-3xl"><MapPin className="shrink-0 text-[#ec3b78]" size={24} /> Données personnelles et signalements</h2>
            <p className="mt-4 text-sm leading-7 text-[#756960] sm:text-[15px]">Le traitement des données personnelles est décrit dans la <Link href="/politique-confidentialite" className="font-bold text-[#1a6b68] underline-offset-2 hover:underline">Politique de confidentialité</Link>. Pour signaler un contenu illicite, utilisez la fonction « Signaler » sur un profil ou dans une conversation, ou écrivez à <a href="mailto:contact@aras.sn" className="font-bold text-[#ec3b78] hover:underline">contact@aras.sn</a>.</p>
          </section>
        </article>
      </div>
    </main>
  );
}
