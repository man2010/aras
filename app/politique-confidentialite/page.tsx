import type { Metadata } from 'next';
import Link from 'next/link';
import {
  BellRing,
  BookOpen,
  Clock3,
  Cookie,
  Database,
  FileText,
  Globe2,
  LockKeyhole,
  Mail,
  ShieldCheck,
  UserRound,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Politique de confidentialité',
  description: 'Découvrez quelles données ARAS traite, pourquoi, pendant combien de temps et comment exercer vos droits.',
};

type PolicyCard = { title: string; description: string; detail?: string };
type PolicySection = {
  id: string;
  title: string;
  icon: typeof ShieldCheck;
  paragraphs?: string[];
  bullets?: string[];
  cards?: PolicyCard[];
};

const sections: PolicySection[] = [
  {
    id: 'responsable',
    title: '1. Responsable du traitement',
    icon: ShieldCheck,
    paragraphs: [
      'ARAS GROUP est responsable du traitement de vos données personnelles. Le traitement s’inscrit dans le cadre de la loi sénégalaise n° 2008-12 du 25 janvier 2008 relative à la protection des données à caractère personnel et, pour les personnes résidant dans l’Union européenne, du Règlement général sur la protection des données (RGPD).',
      'Cette politique complète les Conditions générales d’utilisation. En cas de question sur vos données, écrivez à contact@aras.sn.',
    ],
  },
  {
    id: 'donnees',
    title: '2. Données collectées',
    icon: Database,
    paragraphs: ['Les données sont fournies par vous lorsque vous utilisez ARAS, ou générées par le fonctionnement et la sécurité du service.'],
    cards: [
      { title: 'Inscription', description: 'Nom ou pseudonyme, numéro de téléphone, adresse e-mail, compte Google, date de naissance et sexe.', detail: 'Fournies par vous' },
      { title: 'Profil', description: 'Photos, biographie, profession, centres d’intérêt, langues, situation matrimoniale, localisation et préférences de recherche.', detail: 'Fournies par vous' },
      { title: 'Religion', description: 'Cette information est facultative. Si vous la renseignez, elle est traitée avec votre consentement explicite.', detail: 'Consentement révocable' },
      { title: 'Utilisation du service', description: 'Likes, matchs, messages, signalements et historique des connexions.', detail: 'Fournies par vous ou générées lors de l’utilisation' },
      { title: 'SARA', description: 'Les messages que vous envoyez à l’assistant et les réponses générées.', detail: 'Fournies par vous' },
      { title: 'Paiements', description: 'Formule, montant, date et référence de transaction Wave ou Orange Money.', detail: 'Vous et l’opérateur de paiement' },
      { title: 'Membres Golden', description: 'Prénom ou pseudonyme, genre, date de naissance, ville, situation matrimoniale, critères et coordonnées.', detail: 'Fournies par vous' },
      { title: 'Données techniques', description: 'Adresse IP, appareil, système d’exploitation, navigateur, journaux de connexion et résultat du contrôle anti-robot.', detail: 'Générées automatiquement' },
    ],
  },
  {
    id: 'finalites',
    title: '3. Pourquoi nous utilisons vos données',
    icon: BellRing,
    paragraphs: ['Chaque traitement répond à une finalité précise et à une base légale.'],
    cards: [
      { title: 'Compte, profils et échanges', description: 'Créer votre compte, faire fonctionner le service, proposer des profils compatibles et permettre les échanges.', detail: 'Exécution du contrat (CGU)' },
      { title: 'Religion sur le profil', description: 'Afficher cette information uniquement si vous choisissez de la renseigner.', detail: 'Votre consentement explicite, révocable à tout moment' },
      { title: 'SARA', description: 'Traiter votre demande et produire une réponse de l’assistant.', detail: 'Exécution du contrat' },
      { title: 'Abonnements, événements et Membres Golden', description: 'Gérer les formules, les inscriptions aux événements et les demandes Golden.', detail: 'Exécution du contrat' },
      { title: 'Paiements et comptabilité', description: 'Suivre les transactions et respecter les obligations comptables.', detail: 'Obligation légale et contrat' },
      { title: 'Sécurité et modération', description: 'Prévenir les faux profils, les robots et la fraude, traiter les signalements et protéger les membres.', detail: 'Intérêt légitime' },
      { title: 'Amélioration du service', description: 'Comprendre le fonctionnement de la plateforme et améliorer ses services.', detail: 'Intérêt légitime' },
      { title: 'Rappels d’abonnement', description: 'Vous prévenir de la fin prochaine de votre formule.', detail: 'Exécution du contrat' },
      { title: 'Actualités ARAS', description: 'Vous envoyer des informations sur ARAS lorsque vous y avez consenti.', detail: 'Votre consentement, révocable à tout moment' },
    ],
  },
  {
    id: 'destinataires',
    title: '4. Qui peut voir vos données',
    icon: LockKeyhole,
    paragraphs: [
      'Les autres membres voient les informations de votre profil que vous choisissez de partager. Ils ne voient pas votre adresse e-mail, votre numéro de téléphone ni vos informations de paiement.',
      'Les demandes Membres Golden sont accessibles à l’équipe ARAS dans la console d’administration et ne sont pas envoyées par e-mail. Les personnes habilitées de l’équipe peuvent accéder aux données nécessaires à la modération et au support, dans le cadre de leurs fonctions.',
      'ARAS fait appel à des prestataires techniques pour faire fonctionner le site, l’hébergement, la base de données et les photos, l’envoi de SMS et d’e-mails, les notifications, le contrôle anti-robot, l’assistant SARA et les paiements. Les prestataires agissent sur instruction d’ARAS. Les informations de l’éditeur et de l’hébergement sont présentées dans les mentions légales.',
      'Pour la sécurité des profils, les photos peuvent être analysées par Google Cloud Vision afin de détecter des visages, des contenus inappropriés et de possibles correspondances d’images en ligne. Les résultats servent d’indices à la modération humaine ; ils ne constituent pas à eux seuls une décision définitive.',
      'Nous pouvons transmettre les informations nécessaires aux autorités lorsque la loi l’exige. ARAS ne vend ni ne loue vos données personnelles.',
    ],
    cards: [
      { title: 'Hébergement du site', description: 'OVH SAS, 2 rue Kellermann, 59100 Roubaix, France.', detail: 'D’après les informations de l’éditeur' },
      { title: 'Base de données et photos', description: 'Supabase, Inc., États-Unis.', detail: 'D’après les informations de l’éditeur' },
      { title: 'Analyse de photos', description: 'Google Cloud Vision traite les images soumises à l’analyse de sécurité et de modération.', detail: 'Analyse automatisée utilisée par l’équipe de modération' },
    ],
  },
  {
    id: 'sara',
    title: '5. Traitement des échanges avec SARA',
    icon: BookOpen,
    paragraphs: [
      'Les messages que vous envoyez à SARA sont transmis au service de modèle Ollama configuré pour ARAS afin de générer les réponses. Selon la configuration du service, le modèle peut fonctionner sur une instance d’ARAS ou via Ollama Cloud.',
      'N’envoyez pas à SARA d’informations que vous ne souhaitez pas voir traitées par ce service. Les réponses sont des conseils généraux et peuvent comporter des erreurs.',
    ],
  },
  {
    id: 'transferts',
    title: '6. Transferts hors du Sénégal',
    icon: Globe2,
    paragraphs: [
      'Certains prestataires peuvent traiter des données en dehors du Sénégal, notamment aux États-Unis ou dans l’Union européenne. Ces transferts sont encadrés par des garanties contractuelles et, lorsque la loi l’exige, par les autorisations nécessaires auprès de la Commission de protection des données personnelles (CDP).',
    ],
  },
  {
    id: 'conservation',
    title: '7. Durées de conservation',
    icon: Clock3,
    paragraphs: ['Nous conservons les données pendant la durée nécessaire aux finalités décrites ci-dessus, sous réserve des obligations légales et des besoins de sécurité.'],
    cards: [
      { title: 'Compte et profil', description: 'Pendant l’inscription, puis suppression ou anonymisation sous 30 jours après la fermeture du compte.' },
      { title: 'Compte inactif', description: 'Suppression après deux ans sans connexion, après un avertissement.' },
      { title: 'Messages et conversations SARA', description: 'Supprimés avec le compte.' },
      { title: 'Demande Membres Golden', description: 'Pendant l’adhésion, puis 12 mois.' },
      { title: 'Données de paiement', description: '10 ans pour répondre aux obligations comptables.' },
      { title: 'Compte banni pour fraude', description: 'Éléments d’identification conservés 3 ans afin d’empêcher la réinscription.' },
      { title: 'Journaux techniques', description: '12 mois.' },
    ],
  },
  {
    id: 'droits',
    title: '8. Vos droits',
    icon: FileText,
    paragraphs: [
      'Vous pouvez consulter vos informations, modifier votre profil, supprimer votre compte, demander l’accès à vos données, leur rectification ou leur effacement, vous opposer à un traitement ou retirer votre consentement. Les personnes résidant dans l’Union européenne peuvent également demander la portabilité de leurs données, sous réserve des obligations légales.',
      'Pour exercer vos droits, écrivez à contact@aras.sn. ARAS indique répondre sous 30 jours. Vous pouvez également saisir la CDP au Sénégal ou l’autorité de protection des données de votre pays de résidence, par exemple la CNIL en France.',
    ],
  },
  {
    id: 'securite',
    title: '9. Sécurité',
    icon: ShieldCheck,
    paragraphs: [
      'ARAS met en œuvre des mesures techniques et organisationnelles pour protéger vos données contre les accès non autorisés, la perte, la modification et la divulgation. Elles comprennent notamment les connexions chiffrées HTTPS, la limitation des accès aux personnes habilitées, la protection des mots de passe et des sauvegardes régulières.',
      'Aucun système informatique ne garantit une sécurité absolue. En cas de violation présentant un risque, ARAS informe les autorités compétentes et les personnes concernées conformément aux obligations applicables.',
    ],
  },
  {
    id: 'cookies',
    title: '10. Cookies et technologies utilisées',
    icon: Cookie,
    paragraphs: [
      'ARAS utilise le stockage local du navigateur, des jetons de session et des cookies nécessaires au fonctionnement du service. Ces technologies maintiennent votre session, mémorisent vos préférences, contribuent aux performances et protègent le site.',
      'Les notifications sont utilisées si vous les activez. Le contrôle anti-robot peut également déposer ses propres cookies. Vous pouvez gérer les cookies depuis les réglages de votre navigateur.',
    ],
  },
  {
    id: 'mineurs',
    title: '11. Mineurs',
    icon: UserRound,
    paragraphs: ['ARAS est réservé aux personnes âgées de 18 ans ou plus. Tout compte appartenant à un mineur est supprimé dès sa découverte.'],
  },
  {
    id: 'modifications',
    title: '12. Modifications de cette politique',
    icon: FileText,
    paragraphs: ['Cette politique peut évoluer. Les changements importants sont annoncés avant leur entrée en vigueur, par e-mail ou sur le site.'],
  },
];

export default function PolitiqueConfidentialitePage() {
  return (
    <main className="min-h-screen bg-[#f8f9fd] px-5 pb-24 pt-[105px] lg:px-8 lg:pt-[130px]">
      <div className="mx-auto max-w-[1120px]">
        <header className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#edf7f6] text-[#1a6b68]">
            <ShieldCheck size={27} />
          </div>
          <p className="mt-6 text-xs font-extrabold uppercase tracking-[.22em] text-[#1a6b68]">Protection des données</p>
          <h1 className="font-display mt-4 text-4xl tracking-[-.045em] text-[#241c18] sm:text-6xl">
            Politique de <span className="italic text-[#ec3b78]">confidentialité</span>
          </h1>
          <p className="mx-auto mt-5 max-w-[760px] text-[15px] leading-7 text-[#756960] sm:text-base">
            Chez ARAS, la protection de votre vie privée est une priorité. Cette politique explique quelles données nous collectons, pourquoi nous les utilisons, combien de temps nous les gardons et quels sont vos droits.
          </p>
          <p className="mt-3 text-xs font-bold uppercase tracking-[.16em] text-[#9a8b82]">Dernière mise à jour : 14 octobre 2026</p>
        </header>

        <div className="mt-12 flex flex-wrap justify-center gap-3 text-sm">
          <Link href="/cgu" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#dfd2c6] bg-white px-4 font-bold text-[#625852] transition hover:border-[#1a6b68] hover:text-[#1a6b68]">
            <FileText size={16} /> Conditions générales
          </Link>
          <a href="mailto:contact@aras.sn" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#dfd2c6] bg-white px-4 font-bold text-[#625852] transition hover:border-[#1a6b68] hover:text-[#1a6b68]">
            <Mail size={16} /> contact@aras.sn
          </a>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-12">
          <aside className="lg:sticky lg:top-[100px] lg:max-h-[calc(100vh-120px)] lg:self-start lg:overflow-y-auto">
            <nav aria-label="Sommaire de la politique de confidentialité" className="rounded-2xl border border-[#eadfd5] bg-white p-5 shadow-[0_6px_22px_rgba(83,46,32,.05)]">
              <p className="text-xs font-extrabold uppercase tracking-[.18em] text-[#1a6b68]">Sommaire</p>
              <ol className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm lg:grid-cols-1">
                {sections.map((section) => (
                  <li key={section.id}>
                    <a href={`#${section.id}`} className="block rounded-lg px-2 py-1.5 text-[#756960] transition hover:bg-[#f8f9fd] hover:text-[#241c18]">
                      {section.title}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          </aside>

          <article className="min-w-0 space-y-5">
            {sections.map((section) => {
              const Icon = section.icon;
              return (
                <section key={section.id} id={section.id} className="scroll-mt-[120px] rounded-2xl border border-[#eadfd5] bg-white p-5 shadow-[0_6px_22px_rgba(83,46,32,.05)] sm:p-8">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f8f9fd] text-[#ec3b78]"><Icon size={18} /></div>
                    <h2 className="font-display text-xl tracking-[-.03em] text-[#241c18] sm:text-2xl">{section.title}</h2>
                  </div>
                  {section.paragraphs && <div className="mt-4 space-y-3 text-sm leading-7 text-[#756960] sm:text-[15px]">
                    {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                  </div>}
                  {section.bullets && <ul className="mt-4 space-y-2 text-sm leading-6 text-[#756960] sm:text-[15px]">
                    {section.bullets.map((bullet) => <li key={bullet} className="flex gap-3"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#ec3b78]" aria-hidden="true" /><span>{bullet}</span></li>)}
                  </ul>}
                  {section.cards && <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    {section.cards.map((card) => <div key={card.title} className="min-w-0 rounded-xl border border-[#eee7e1] bg-[#fcfbfa] p-4">
                      <h3 className="text-sm font-extrabold text-[#241c18]">{card.title}</h3>
                      <p className="mt-1.5 text-sm leading-6 text-[#756960]">{card.description}</p>
                      {card.detail && <p className="mt-2 text-xs font-bold leading-5 text-[#1a6b68]">{card.detail}</p>}
                    </div>)}
                  </div>}
                </section>
              );
            })}

            <section className="rounded-2xl bg-[#241c18] p-6 text-white sm:p-8">
              <h2 className="font-display text-2xl tracking-[-.03em] sm:text-3xl">Une question sur vos données ?</h2>
              <p className="mt-3 max-w-[520px] text-sm leading-7 text-white/70 sm:text-[15px]">Notre équipe peut vous renseigner sur cette politique et vous aider à exercer vos droits.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/contact" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#ec3b78] px-5 py-3 text-sm font-extrabold text-white transition hover:bg-[#c92e63]">Nous contacter</Link>
                <a href="mailto:contact@aras.sn" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 px-5 py-3 text-sm font-extrabold text-white transition hover:border-white/40"><Mail size={16} /> contact@aras.sn</a>
              </div>
            </section>
          </article>
        </div>
      </div>
    </main>
  );
}
