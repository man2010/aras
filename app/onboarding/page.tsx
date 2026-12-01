'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, BookOpen, Briefcase, Camera, Check, Cigarette, ClipboardList, Heart, Languages, MapPin, MessageCircle, Plus, UserRound, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { uploadProfilePhoto } from '@/lib/profile-photo-upload';

type Gender = 'Homme' | 'Femme';
type Step = 0 | 1 | 2 | 3 | 4 | 5;
type LocationMode = 'manual' | 'automatic';
type MaritalStatus = { label: string; value: string };
type LocationSuggestion = { label: string; city: string; lat: number; lng: number };
type OnboardingDraft = {
  version: 1;
  step: Step;
  name: string;
  gender: Gender | '';
  birthdate: string;
  locationLabel: string;
  cityName: string;
  locationMode: LocationMode;
  manualCity: string;
  manualAddress: string;
  manualSelectedLabel: string;
  resolvedCity: string;
  lat: number | null;
  lng: number | null;
  primaryPhoto: string;
  extraPhotos: Array<string | null>;
  profession: string;
  interests: string[];
  languages: string[];
  religion: string;
  caste: string;
  maritalStatus: string;
  smokingHabit: string;
  bio: string;
};
type PhotonFeature = {
  properties?: Record<string, string | undefined>;
  geometry?: { coordinates?: [number, number] };
};

const INTEREST_OPTIONS = ['Musique', 'Voyages', 'Cuisine', 'Sport', 'Lecture', 'Cinéma', 'Danse', 'Art', 'Photographie', 'Mode', 'Tech', 'Nature', 'Yoga', 'Gaming', 'Animaux'];
const LANGUAGE_OPTIONS = ['Français', 'Wolof', 'Pulaar', 'Sérère', 'Diola', 'Mandingue', 'Soninké', 'Manjak', 'Mancagne', 'Préfère ne rien dire', 'Anglais', 'Arabe'];
const RELIGION_OPTIONS = ['Islam', 'Christianisme', 'Préfère ne rien dire'];
const PREFERENCE_OPTIONS = ['Gueer', 'Gueweul', 'Laobé', 'Tègg', 'Oudé', 'Rabb', 'Gnégho', 'Préfère ne rien dire'];
const MARITAL_OPTIONS: MaritalStatus[] = [
  { label: 'Célibataire', value: 'single' }, { label: 'Marié(e)', value: 'married' },
  { label: 'Divorcé(e)', value: 'divorced' }, { label: 'Veuf/Veuve', value: 'widowed' },
];
const SMOKING_OPTIONS = ['Non fumeur', 'Fumeur'];
const PHOTON_API_URL = 'https://photon.komoot.io/api/';

function ageFromBirthdate(value: string) {
  const birth = new Date(value);
  if (Number.isNaN(birth.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDelta = today.getMonth() - birth.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}

function isValidFullName(value: string) {
  const normalized = value.trim().replace(/\s+/g, ' ');
  // Accept common name separators and digits inside names (e.g. Sylla21),
  // while rejecting values made only of digits.
  return /\p{L}/u.test(normalized)
    && /^[\p{L}\p{M}\p{N}]+(?:[ '\u2019-][\p{L}\p{M}\p{N}]+)*$/u.test(normalized);
}

function keepNameCharacters(value: string) {
  return value.replace(/[^\p{L}\p{M}\p{N}\s'\u2019-]/gu, '').replace(/ {2,}/g, ' ');
}

function ChoiceGroup({ label, options, selected, onToggle }: { label: string; options: string[]; selected: string[]; onToggle: (value: string) => void }) {
  return (
    <div>
      <p className="text-sm font-bold text-[#625852] dark:text-white/80">{label}</p>
      <div className="mt-2 flex flex-wrap gap-2 rounded-2xl bg-[#f8f9fd] p-3 dark:bg-white/[0.04]">
        {options.map((option) => {
          const active = selected.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              onClick={() => onToggle(option)}
              className={`rounded-full border px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${active ? 'border-[#ec3b78] bg-[#ffedf4] text-[#d63373] dark:border-[#ff7ab3] dark:bg-[#3a1e2a] dark:text-[#f9bfd2]' : 'border-[#dfdfe7] bg-white text-[#756960] hover:border-[#ec3b78] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white/75'}`}
            >
              {option}
            </button>
          );
        })}
      </div>
    </div>
  );
}

async function reverseGeocode(lat: number, lng: number): Promise<{ label: string; city: string }> {
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`);
    if (!response.ok) return { label: '', city: '' };
    const data = await response.json();
    const address = data?.address ?? {};
    return {
      label: data?.display_name || '',
      city: address.city || address.town || address.village || address.municipality || address.county || address.state_district || address.state || '',
    };
  } catch {
    return { label: '', city: '' };
  }
}

function parseLocationSuggestions(features: PhotonFeature[]): LocationSuggestion[] {
  return features.flatMap((feature) => {
    const properties = feature.properties ?? {};
    const coordinates = feature.geometry?.coordinates;
    if (!coordinates || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) return [];
    const city = properties.city || properties.town || properties.village || properties.municipality || properties.district || properties.county || properties.state || properties.name || '';
    const label = [
      properties.name,
      properties.housenumber && properties.street ? `${properties.housenumber} ${properties.street}` : properties.street,
      properties.postcode,
      properties.city || properties.town || properties.village || properties.municipality || properties.district,
      properties.state,
      properties.country,
    ].filter((part, index, parts) => Boolean(part) && parts.indexOf(part) === index).join(', ');
    if (!label || !city) return [];
    return [{ label, city, lng: coordinates[0], lat: coordinates[1] }];
  });
}

export default function OnboardingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const hiddenFileInputRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<Step>(0);
  const [draftLoadedForUser, setDraftLoadedForUser] = useState<string | null>(null);
  const [draftLoadError, setDraftLoadError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [name, setName] = useState('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [birthdate, setBirthdate] = useState('');
  const [age, setAge] = useState(0);
  const [locationLabel, setLocationLabel] = useState('');
  const [cityName, setCityName] = useState('');
  const [locationMode, setLocationMode] = useState<LocationMode>('manual');
  const [manualCity, setManualCity] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualSelectedLabel, setManualSelectedLabel] = useState('');
  const [resolvedCity, setResolvedCity] = useState('');
  const [citySuggestions, setCitySuggestions] = useState<LocationSuggestion[]>([]);
  const [addressSuggestions, setAddressSuggestions] = useState<LocationSuggestion[]>([]);
  const [citySearchLoading, setCitySearchLoading] = useState(false);
  const [addressSearchLoading, setAddressSearchLoading] = useState(false);
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [primaryPhoto, setPrimaryPhoto] = useState('');
  const [extraPhotos, setExtraPhotos] = useState<Array<string | null>>(Array(6).fill(null));
  const [pendingSlot, setPendingSlot] = useState<number | null>(null);
  const [profession, setProfession] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [religion, setReligion] = useState('');
  const [caste, setCaste] = useState('');
  const [maritalStatus, setMaritalStatus] = useState('');
  const [smokingHabit, setSmokingHabit] = useState('');
  const [bio, setBio] = useState('');

  const applyDraft = useCallback((draft: Partial<OnboardingDraft>) => {
    if (Number.isInteger(draft.step) && (draft.step as number) >= 0 && (draft.step as number) <= 5) setStep(draft.step as Step);
    if (typeof draft.name === 'string') setName(draft.name);
    if (draft.gender === '' || draft.gender === 'Homme' || draft.gender === 'Femme') setGender(draft.gender);
    if (typeof draft.birthdate === 'string') setBirthdate(draft.birthdate);
    if (typeof draft.locationLabel === 'string') setLocationLabel(draft.locationLabel);
    if (typeof draft.cityName === 'string') setCityName(draft.cityName);
    if (draft.locationMode === 'manual' || draft.locationMode === 'automatic') setLocationMode(draft.locationMode);
    if (typeof draft.manualCity === 'string') setManualCity(draft.manualCity);
    if (typeof draft.manualAddress === 'string') setManualAddress(draft.manualAddress);
    if (typeof draft.manualSelectedLabel === 'string') setManualSelectedLabel(draft.manualSelectedLabel);
    if (typeof draft.resolvedCity === 'string') setResolvedCity(draft.resolvedCity);
    if (typeof draft.lat === 'number' || draft.lat === null) setLat(draft.lat);
    if (typeof draft.lng === 'number' || draft.lng === null) setLng(draft.lng);
    if (typeof draft.primaryPhoto === 'string') setPrimaryPhoto(draft.primaryPhoto);
    if (Array.isArray(draft.extraPhotos) && draft.extraPhotos.length === 6 && draft.extraPhotos.every((photo) => photo === null || typeof photo === 'string')) setExtraPhotos(draft.extraPhotos);
    if (typeof draft.profession === 'string') setProfession(draft.profession);
    if (Array.isArray(draft.interests) && draft.interests.every((item) => typeof item === 'string')) setInterests(draft.interests);
    if (Array.isArray(draft.languages) && draft.languages.every((item) => typeof item === 'string')) setLanguages(draft.languages);
    if (typeof draft.religion === 'string') setReligion(draft.religion);
    if (typeof draft.caste === 'string') setCaste(draft.caste);
    if (typeof draft.maritalStatus === 'string') setMaritalStatus(draft.maritalStatus);
    if (typeof draft.smokingHabit === 'string') setSmokingHabit(draft.smokingHabit);
    if (typeof draft.bio === 'string') setBio(draft.bio);
  }, []);

  useEffect(() => {
    if (!user) return;

    const draftKey = `aras:onboarding-draft:${user.id}`;
    let cancelled = false;
    setDraftLoadError(false);
    void (async () => {
      let draft: Partial<OnboardingDraft> | null = null;
      const { data, error } = await supabase.from('profiles').select('onboarding_draft,onboarding_completed,profile_status').eq('id', user.id).maybeSingle();
      if (cancelled) return;
      if (error) {
        setDraftLoadError(true);
        return;
      }
      if (data?.onboarding_completed === true && data.profile_status === 'completed') {
        router.replace('/espace');
        return;
      }
      if (data?.onboarding_draft && typeof data.onboarding_draft === 'object') {
        draft = data.onboarding_draft as Partial<OnboardingDraft>;
      }
      // Import drafts made by the previous device-only version when no server draft exists.
      if (!draft?.version) {
        try {
          const rawDraft = window.localStorage.getItem(draftKey);
          if (rawDraft) draft = JSON.parse(rawDraft) as Partial<OnboardingDraft>;
        } catch {
          // A corrupt or unavailable local draft should not prevent onboarding.
        }
      }
      if (draft?.version === 1) applyDraft(draft);
      setDraftLoadedForUser(user.id);
    })();
    return () => { cancelled = true; };
  }, [user, applyDraft, router]);

  useEffect(() => {
    if (!user || draftLoadedForUser !== user.id) return;
    const draft: OnboardingDraft = {
      version: 1, step, name, gender, birthdate, locationLabel, cityName, locationMode,
      manualCity, manualAddress, manualSelectedLabel, resolvedCity, lat, lng, primaryPhoto,
      extraPhotos, profession, interests, languages, religion, caste, maritalStatus, smokingHabit, bio,
    };
    try {
      window.localStorage.setItem(`aras:onboarding-draft:${user.id}`, JSON.stringify(draft));
    } catch {
      // Storage can be disabled or full; the form remains usable for this visit.
    }
    const timeout = window.setTimeout(() => {
      void supabase.from('profiles').update({ onboarding_draft: draft }).eq('id', user.id).select('id').maybeSingle()
        .then(({ data, error }) => {
          if (!error && data) {
            try { window.localStorage.removeItem(`aras:onboarding-draft:${user.id}`); } catch { /* Ignore unavailable storage. */ }
          }
        });
    }, 500);
    return () => window.clearTimeout(timeout);
  }, [user, draftLoadedForUser, step, name, gender, birthdate, locationLabel, cityName, locationMode, manualCity, manualAddress, manualSelectedLabel, resolvedCity, lat, lng, primaryPhoto, extraPhotos, profession, interests, languages, religion, caste, maritalStatus, smokingHabit, bio]);

  const steps = ['Profil', 'Localisation', 'Photo principale', 'Photos', 'Infos facultatives', 'Aperçu'];
  const isAdult = useMemo(() => age >= 18, [age]);

  const stepReady = useMemo(() => {
    if (step === 0) return Boolean(isValidFullName(name) && gender && birthdate && isAdult);
    if (step === 1) {
      return locationMode === 'automatic'
        ? Boolean(locationLabel.trim() && cityName.trim() && lat !== null && lng !== null)
        : Boolean(manualCity.trim());
    }
    if (step === 2) return Boolean(primaryPhoto);
    if (step === 3) return true;
    return true;
  }, [step, name, gender, birthdate, isAdult, primaryPhoto, locationLabel, cityName, lat, lng, locationMode, manualCity]);

  useEffect(() => {
    if (!user) router.push('/connexion');
  }, [user, router]);

  useEffect(() => {
    if (!birthdate) {
      setAge(0);
      return;
    }
    setAge(ageFromBirthdate(birthdate));
  }, [birthdate]);

  useEffect(() => {
    const query = manualCity.trim();
    if (locationMode !== 'manual' || manualAddress.trim().length >= 3 || query.length < 2 || query === resolvedCity) {
      setCitySuggestions([]);
      setCitySearchLoading(false);
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setCitySearchLoading(true);
      try {
        const params = new URLSearchParams({ q: query, lang: 'fr', limit: '6', layer: 'city' });
        params.append('layer', 'locality');
        const response = await fetch(`${PHOTON_API_URL}?${params.toString()}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Location search failed');
        const data = await response.json();
        setCitySuggestions(parseLocationSuggestions(data?.features ?? []));
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setCitySuggestions([]);
      } finally {
        if (!controller.signal.aborted) setCitySearchLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [manualCity, manualAddress, resolvedCity, locationMode]);

  useEffect(() => {
    const query = manualAddress.trim();
    if (locationMode !== 'manual' || query.length < 3 || query === manualSelectedLabel) {
      setAddressSuggestions([]);
      setAddressSearchLoading(false);
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setAddressSearchLoading(true);
      try {
        const params = new URLSearchParams({ q: [query, manualCity.trim()].filter(Boolean).join(' '), lang: 'fr', limit: '6', layer: 'house' });
        params.append('layer', 'street');
        params.append('layer', 'district');
        params.append('layer', 'locality');
        const response = await fetch(`${PHOTON_API_URL}?${params.toString()}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Address search failed');
        const data = await response.json();
        setAddressSuggestions(parseLocationSuggestions(data?.features ?? []));
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setAddressSuggestions([]);
      } finally {
        if (!controller.signal.aborted) setAddressSearchLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [manualAddress, manualCity, manualSelectedLabel, locationMode]);

  const detectLocation = async () => {
    setMessage('');
    setLocationMode('automatic');
    setLat(null);
    setLng(null);
    setLocationLabel('');
    setCityName('');
    if (!navigator.geolocation) {
      setMessage('La géolocalisation n’est pas disponible sur cet appareil. Tu peux saisir ta ville manuellement.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        setLat(latitude);
        setLng(longitude);
        const location = await reverseGeocode(latitude, longitude);
        if (!location.label || !location.city) {
          setLocationLabel('');
          setCityName('');
          setLat(null);
          setLng(null);
          setMessage('Nous n’avons pas pu déterminer ta ville. Autorise la localisation et réessaie.');
          return;
        }
        setLocationLabel(location.label);
        setCityName(location.city);
      },
      (error) => setMessage(error.code === error.PERMISSION_DENIED
        ? 'Accès à la localisation refusé. Saisis ta ville manuellement ou autorise la localisation dans les réglages du navigateur.'
        : 'Nous n’avons pas pu récupérer ta localisation. Tu peux saisir ta ville manuellement.'),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 }
    );
  };

  const useManualLocation = () => {
    setLocationMode('manual');
    setMessage('');
    setLat(null);
    setLng(null);
    setManualSelectedLabel('');
  };

  const selectManualLocation = (suggestion: LocationSuggestion) => {
    setManualCity(suggestion.city);
    setManualAddress(suggestion.label);
    setManualSelectedLabel(suggestion.label);
    setResolvedCity(suggestion.city);
    setLat(suggestion.lat);
    setLng(suggestion.lng);
    setCitySuggestions([]);
    setAddressSuggestions([]);
    setMessage('');
  };

  const selectManualCity = (suggestion: LocationSuggestion) => {
    setManualCity(suggestion.city);
    setManualAddress('');
    setManualSelectedLabel(suggestion.label);
    setResolvedCity(suggestion.city);
    setLat(suggestion.lat);
    setLng(suggestion.lng);
    setCitySuggestions([]);
    setAddressSuggestions([]);
    setMessage('');
  };

  const uploadPhoto = async (file: File) => {
    if (!user) return '';
    return uploadProfilePhoto(file);
  };

  const handleSelectFile = async (file?: File | null) => {
    if (!file) return;
    setLoading(true);
    setMessage('');

    try {
      const url = await uploadPhoto(file);
      if (pendingSlot === null) {
        setPrimaryPhoto(url);
      } else {
        setExtraPhotos((prev) => {
          const next = [...prev];
          next[pendingSlot] = url;
          return next;
        });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Erreur lors de l’upload.');
    } finally {
      setLoading(false);
      setPendingSlot(null);
      if (hiddenFileInputRef.current) hiddenFileInputRef.current.value = '';
    }
  };

  const saveProfile = async () => {
    if (!user) return;
    if (!isValidFullName(name)) {
      setMessage('Saisis un nom valide. Une suite de chiffres seule n’est pas acceptée.');
      return;
    }
    if (!isAdult) {
      setMessage('Vous devez avoir au moins 18 ans pour continuer.');
      return;
    }
    if (!primaryPhoto) {
      setMessage('Veuillez ajouter une photo de profil avant de continuer.');
      return;
    }

    setLoading(true);
    setMessage('');

    const photos = [primaryPhoto, ...extraPhotos.filter(Boolean)] as string[];
    const savedCity = locationMode === 'manual' ? manualCity.trim() : cityName.trim();
    const savedLocationLabel = locationMode === 'manual'
      ? manualSelectedLabel || [manualAddress.trim(), manualCity.trim()].filter(Boolean).join(', ')
      : locationLabel.trim();
    const payload = {
      full_name: name.trim(),
      gender,
      birthdate,
      city: savedCity,
      zone: savedLocationLabel,
      location_label: savedLocationLabel,
      lat,
      lng,
      profession: profession.trim() || null,
      interests,
      languages,
      religion: religion || null,
      caste: caste || null,
      marital_status: maritalStatus || null,
      smoking_habit: smokingHabit || null,
      bio: bio.trim(),
      avatar_urls: photos.length > 0 ? photos : undefined,
      photos,
      profile_status: 'completed',
      onboarding_completed: true,
      onboarding_draft: null,
      is_active: true,
    };

    const { error } = await supabase.from('profiles').upsert({ id: user.id, ...payload }, { onConflict: 'id' });
    if (error) {
      setMessage(error.message);
      setLoading(false);
      return;
    }

    try { window.localStorage.removeItem(`aras:onboarding-draft:${user.id}`); } catch { /* Ignore unavailable storage. */ }
    router.push('/espace?welcome=1');
  };

  const nextStep = () => {
    if (step === 5) {
      saveProfile();
      return;
    }

    if (step === 0 && !isValidFullName(name)) {
      setMessage('Saisis un nom valide. Une suite de chiffres seule n’est pas acceptée.');
      return;
    }

    if (!stepReady) {
      setMessage(step === 1
        ? 'Indique ta ville ou récupère ta position automatiquement pour continuer.'
        : 'Veuillez compléter cette étape avant de continuer.');
      return;
    }

    setMessage('');
    setStep((prev) => Math.min(prev + 1, 5) as Step);
  };

  const skipStep = () => {
    setMessage('');
    setStep((prev) => Math.min(prev + 1, 5) as Step);
  };

  const prevStep = () => {
    setMessage('');
    setStep((prev) => Math.max(prev - 1, 0) as Step);
  };

  if (!user) return null;

  if (draftLoadError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f8f9fd] px-5 text-[#241c18] dark:bg-[#0d0d10] dark:text-white">
        <section className="w-full max-w-md rounded-3xl border border-[#eadfd5] bg-white p-7 text-center shadow-xl dark:border-white/10 dark:bg-[#17181b]">
          <h1 className="font-display text-2xl">Impossible de vérifier ton profil</h1>
          <p className="mt-3 text-sm leading-6 text-[#756960] dark:text-white/65">Réessaie dans un instant. Ton avancement ne sera pas réinitialisé.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-6 min-h-12 w-full rounded-full bg-[#ed3479] px-5 py-3 font-bold text-white">Réessayer</button>
        </section>
      </main>
    );
  }

  if (draftLoadedForUser !== user.id) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f8f9fd] px-5 text-[#241c18] dark:bg-[#0d0d10] dark:text-white">
        <p className="rounded-full bg-white px-5 py-3 text-sm font-semibold shadow dark:bg-[#17181b]">Vérification de ton profil…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#f8f9fd] px-3 py-5 text-[#241c18] transition-colors dark:bg-[#0d0d10] dark:text-white sm:px-6 sm:py-10 lg:px-10">
      <input
        ref={hiddenFileInputRef}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={(event) => handleSelectFile(event.target.files?.[0])}
      />

      <div className="mx-auto max-w-6xl rounded-[24px] border border-[#eadfd5] bg-[#f8f9fd] p-4 shadow-[0_24px_70px_rgba(83,46,32,0.10)] dark:border-white/10 dark:bg-[#111214] dark:shadow-[0_40px_120px_rgba(0,0,0,0.55)] sm:rounded-[30px] sm:p-6 lg:p-8">
        <div className="flex flex-col items-start justify-between gap-4 border-b border-[#eadfd5] pb-5 dark:border-white/10 sm:flex-row sm:items-center sm:pb-6">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-[#d63373] dark:text-[#ff7ab3]">Finaliser le profil</p>
            <h1 className="mt-2 font-display text-3xl tracking-[-0.05em] text-[#241c18] dark:text-white sm:mt-3 sm:text-4xl lg:text-5xl">Bienvenue chez ARAS</h1>
          </div>
          <div className="self-start rounded-full border border-[#eadfd5] bg-[#f8f9fd] px-3 py-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#625852] dark:border-white/10 dark:bg-white/5 dark:text-white/80 sm:self-auto sm:px-4 sm:text-xs sm:tracking-[0.18em]">
            Étape {step + 1} / {steps.length}
          </div>
        </div>

        <div className="mt-5 flex gap-1.5 sm:mt-6 sm:gap-2">
          {steps.map((label, index) => (
            <div key={label} className="min-w-0 flex-1 text-center sm:text-left">
              <div className="mb-2 flex h-7 items-center justify-center overflow-hidden text-[8px] font-extrabold uppercase leading-none tracking-normal text-[#756960] dark:text-white/50 sm:h-auto sm:justify-start sm:overflow-visible sm:text-[10px] sm:leading-tight sm:tracking-[0.12em]">
                <span className="hidden sm:inline">{label}</span>
                <span className="whitespace-nowrap sm:hidden">{['Profil', 'Ville', 'Photo', 'Photos', 'Infos', 'Aperçu'][index]}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${index <= step ? 'bg-gradient-to-r from-[#ff7ab3] to-[#ffb4d0]' : 'bg-white/5'}`}
                  style={{ width: `${index < step ? 100 : index === step ? 70 : 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 rounded-[22px] border border-[#eadfd5] bg-white p-4 sm:mt-8 sm:rounded-[28px] sm:p-6 lg:p-8 dark:border-white/10 dark:bg-[#17181b]">
          {step === 0 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ffedf4] text-[#ff3e81]">
                  <UserRound size={18} />
                </div>
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#ff7ab3]">Identité</p>
                  <h2 className="text-xl font-display text-[#241c18] dark:text-white sm:text-2xl">Parlons un peu de toi</h2>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <label className="block text-sm font-bold text-[#625852] dark:text-white/80">
                  Comment t’appelles-tu ?
                  <input
                    value={name}
                    onChange={(event) => { setName(keepNameCharacters(event.target.value)); setMessage(''); }}
                    autoComplete="name"
                    required
                    maxLength={80}
                    aria-invalid={Boolean(name.trim()) && !isValidFullName(name)}
                    className="mt-2 w-full min-w-0 rounded-2xl border border-[#dfd2c6] bg-[#f8f9fd] px-4 py-3.5 text-base text-[#241c18] outline-none transition placeholder:text-[#9a8b82] focus:border-[#ec3b78] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white dark:placeholder:text-white/35 dark:focus:border-[#ff7ab3]"
                    placeholder="Ton prénom et ton nom"
                  />
                  <span className="mt-1.5 block text-xs font-normal text-[#8a7d75] dark:text-white/55">Les chiffres intégrés au nom sont acceptés, mais pas un champ composé uniquement de chiffres.</span>
                  {Boolean(name.trim()) && !isValidFullName(name) && <span className="mt-1 block text-xs font-semibold text-rose-600" role="alert">Saisis au moins une lettre et n’utilise que des caractères valides pour un nom.</span>}
                </label>

                <div className="block text-sm font-bold text-[#625852] dark:text-white/80">
                  Tu es ?
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {(['Homme', 'Femme'] as Gender[]).map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setGender(option)}
                        className={`rounded-2xl border px-4 py-3.5 text-sm font-bold transition ${
                          gender === option ? 'border-[#ec3b78] bg-[#ffedf4] text-[#d63373] dark:border-[#ff7ab3]' : 'border-[#dfd2c6] bg-[#f8f9fd] text-[#625852] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white/70'
                        }`}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block text-sm font-bold text-[#625852] dark:text-white/80">
                  Ta date de naissance
                  <input
                    value={birthdate}
                    onChange={(event) => setBirthdate(event.target.value)}
                    type="date"
                    className="mt-2 w-full min-w-0 rounded-2xl border border-[#dfd2c6] bg-[#f8f9fd] px-4 py-3.5 text-base text-[#241c18] outline-none transition focus:border-[#ec3b78] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white dark:focus:border-[#ff7ab3]"
                  />
                  {birthdate && (
                    <p className={`mt-2 text-xs font-bold ${isAdult ? 'text-[#7fe4cb]' : 'text-[#ff9fb6]'}`}>
                      {isAdult ? 'Âge validé : tu as bien 18 ans ou plus.' : 'Tu dois avoir au moins 18 ans pour continuer.'}
                    </p>
                  )}
                </label>

              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eaf7f4] text-[#1d857a]">
                  <MapPin size={18} />
                </div>
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#7fe4cb]">Localisation</p>
                  <h2 className="text-xl font-display text-[#241c18] dark:text-white sm:text-2xl">Où habites-tu ?</h2>
                </div>
              </div>

              <p className="text-sm text-[#756960] dark:text-white/65">Choisis la méthode qui te convient.</p>
              <div className="grid gap-4 lg:grid-cols-2">
                <button
                  type="button"
                  aria-pressed={locationMode === 'manual'}
                  onClick={useManualLocation}
                  className={`flex min-w-0 items-center justify-center gap-3 rounded-2xl border px-4 py-4 text-center text-sm font-bold transition ${locationMode === 'manual' ? 'border-[#1d857a] bg-[#eaf7f4] text-[#176b63] dark:border-[#7fe4cb] dark:bg-[#17302d] dark:text-[#b8f2e5]' : 'border-[#dfd2c6] bg-[#f8f9fd] text-[#241c18] hover:border-[#1d857a] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white dark:hover:border-[#7fe4cb]'}`}
                >
                  <MapPin size={16} />
                  Saisir ma localisation
                </button>
                <button
                  type="button"
                  aria-pressed={locationMode === 'automatic'}
                  onClick={detectLocation}
                  className={`flex min-w-0 items-center justify-center gap-3 rounded-2xl border px-4 py-4 text-center text-sm font-bold transition ${locationMode === 'automatic' ? 'border-[#1d857a] bg-[#eaf7f4] text-[#176b63] dark:border-[#7fe4cb] dark:bg-[#17302d] dark:text-[#b8f2e5]' : 'border-[#dfd2c6] bg-[#f8f9fd] text-[#241c18] hover:border-[#1d857a] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white dark:hover:border-[#7fe4cb]'}`}
                >
                  <MapPin size={16} className="text-[#1d857a] dark:text-[#7fe4cb]" />
                  Utiliser ma position actuelle
                </button>
              </div>

              {locationMode === 'manual' ? (
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="relative min-w-0">
                    <label className="block text-sm font-bold text-[#625852] dark:text-white/80" htmlFor="onboarding-city-search">Ville</label>
                    <input
                      id="onboarding-city-search"
                      value={manualCity}
                      onChange={(event) => {
                        setManualCity(event.target.value);
                        setResolvedCity('');
                        setManualSelectedLabel('');
                        setLat(null);
                        setLng(null);
                      }}
                      maxLength={100}
                      autoComplete="address-level2"
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={citySuggestions.length > 0}
                      aria-controls="onboarding-city-suggestions"
                      placeholder="Ex. Dakar, Thiès, Paris"
                      className="mt-2 w-full min-w-0 rounded-2xl border border-[#dfd2c6] bg-[#f8f9fd] px-4 py-3.5 text-base font-normal text-[#241c18] outline-none transition placeholder:text-[#9a8b82] focus:border-[#ec3b78] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white dark:placeholder:text-white/35 dark:focus:border-[#ff7ab3]"
                    />
                    {citySearchLoading && <p className="mt-2 text-xs text-[#9a8b82]" role="status">Recherche des villes…</p>}
                    {citySuggestions.length > 0 && (
                      <ul id="onboarding-city-suggestions" role="listbox" className="absolute z-20 mt-2 max-h-60 w-full overflow-auto rounded-2xl border border-[#eadfd5] bg-white p-2 shadow-xl dark:border-white/10 dark:bg-[#202126]">
                        {citySuggestions.map((suggestion) => (
                          <li key={`${suggestion.lat}:${suggestion.lng}`} role="option" aria-selected="false">
                            <button type="button" onClick={() => selectManualCity(suggestion)} className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-[#625852] transition hover:bg-[#ffedf4] hover:text-[#d63373] dark:text-white/80 dark:hover:bg-white/10 dark:hover:text-[#ffb4d0]">
                              <span className="block font-semibold">{suggestion.city}</span>
                              <span className="mt-0.5 block text-xs text-[#9a8b82] dark:text-white/45">{suggestion.label}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="relative min-w-0">
                    <label className="block text-sm font-bold text-[#625852] dark:text-white/80" htmlFor="onboarding-location-search">
                      Adresse ou quartier <span className="font-normal text-[#9a8b82]">(facultatif)</span>
                    </label>
                    <input
                      id="onboarding-location-search"
                      value={manualAddress}
                      onChange={(event) => {
                        setManualAddress(event.target.value);
                        setManualSelectedLabel('');
                        setLat(null);
                        setLng(null);
                      }}
                      maxLength={150}
                      autoComplete="street-address"
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={addressSuggestions.length > 0}
                      aria-controls="onboarding-address-suggestions"
                      placeholder="Saisis une adresse ou un quartier"
                      className="mt-2 w-full min-w-0 rounded-2xl border border-[#dfd2c6] bg-[#f8f9fd] px-4 py-3.5 text-base font-normal text-[#241c18] outline-none transition placeholder:text-[#9a8b82] focus:border-[#ec3b78] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white dark:placeholder:text-white/35 dark:focus:border-[#ff7ab3]"
                    />
                    {addressSearchLoading && <p className="mt-2 text-xs text-[#9a8b82]" role="status">Recherche des quartiers et adresses…</p>}
                    {addressSuggestions.length > 0 && (
                      <ul id="onboarding-address-suggestions" role="listbox" className="absolute z-20 mt-2 max-h-60 w-full overflow-auto rounded-2xl border border-[#eadfd5] bg-white p-2 shadow-xl dark:border-white/10 dark:bg-[#202126]">
                        {addressSuggestions.map((suggestion) => (
                          <li key={`${suggestion.lat}:${suggestion.lng}`} role="option" aria-selected="false">
                            <button type="button" onClick={() => selectManualLocation(suggestion)} className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-[#625852] transition hover:bg-[#ffedf4] hover:text-[#d63373] dark:text-white/80 dark:hover:bg-white/10 dark:hover:text-[#ffb4d0]">
                              <span className="block font-semibold">{suggestion.label}</span>
                              <span className="mt-0.5 block text-xs text-[#9a8b82] dark:text-white/45">{suggestion.city}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {manualSelectedLabel && <p className="sr-only">Position sélectionnée, coordonnées enregistrées.</p>}
                  </div>
                </div>
              ) : (
                <div className="min-w-0 rounded-2xl border border-dashed border-[#dfd2c6] bg-[#f8f9fd] p-4 dark:border-white/10 dark:bg-[#1d1f24]">
                  <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#756960] dark:text-white/50">Localisation récupérée</p>
                  <p className="mt-3 break-words text-sm text-[#625852] dark:text-white/80">
                    {locationLabel ? `${cityName} · ${locationLabel}` : 'Autorise l’accès à ta position pour la récupérer. Si cela ne fonctionne pas, tu peux saisir ta ville manuellement.'}
                  </p>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ffedf4] text-[#ff3e81]">
                  <Camera size={18} />
                </div>
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#ff7ab3]">Photo principale</p>
                  <h2 className="text-xl font-display text-[#241c18] dark:text-white sm:text-2xl">Ajoute ta photo de profil</h2>
                </div>
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    setPendingSlot(null);
                    hiddenFileInputRef.current?.click();
                  }}
                  className="group relative flex h-52 w-52 cursor-pointer items-center justify-center overflow-hidden rounded-full border-4 border-dashed border-[#ff7ab3] bg-[#1d1f24] transition hover:border-[#ffb4d0]"
                >
                  {primaryPhoto ? (
                    <img src={primaryPhoto} alt="Photo principale" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2 text-white/70">
                      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#ffedf4] text-[#ff3e81]">
                        <Camera size={24} />
                      </div>
                      <span className="text-sm font-bold">Clique pour ajouter</span>
                    </div>
                  )}

                  <div className="absolute bottom-4 right-4 flex h-11 w-11 items-center justify-center rounded-full bg-[#ff3e81] text-white shadow-lg shadow-[#ff3e81]/30 transition group-hover:scale-105">
                    <Plus size={20} />
                  </div>
                </button>
              </div>
              <p className="text-center text-xs leading-5 text-[#756960] dark:text-white/60">Chaque photo est vérifiée automatiquement avant son ajout au profil.</p>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#edf4ff] text-[#4d86ff]">
                  <Plus size={18} />
                </div>
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#91b4ff]">Laisse tes photos parler pour toi</p>
                  <h2 className="text-xl font-display text-[#241c18] dark:text-white sm:text-2xl">Les profils avec plusieurs photos attirent bien plus de regards.</h2>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                {extraPhotos.map((photo, index) => (
                  <button
                    key={`slot-${index}`}
                    type="button"
                    onClick={() => {
                      setPendingSlot(index);
                      hiddenFileInputRef.current?.click();
                    }}
                    className="group relative flex aspect-[4/5] w-full items-center justify-center overflow-hidden rounded-[24px] border border-dashed border-white/10 bg-[#1d1f24] transition hover:border-[#91b4ff]"
                  >
                    {photo ? (
                      <img src={photo} alt={`Photo optionnelle ${index + 1}`} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-2 text-white/55">
                        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#edf4ff] text-[#4d86ff]">
                          <Plus size={22} />
                        </div>
                        <span className="text-xs font-bold uppercase tracking-[0.18em]">Ajouter</span>
                      </div>
                    )}
                  </button>
                ))}
              </div>
              <p className="text-center text-xs leading-5 text-[#756960] dark:text-white/60">Chaque photo est vérifiée automatiquement avant son ajout au profil.</p>

            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eaf7f4] text-[#1d857a]"><ClipboardList size={18} /></div>
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#7fe4cb]">Informations facultatives</p>
                  <h2 className="text-xl font-display text-[#241c18] dark:text-white sm:text-2xl">Quelques détails sur toi</h2>
                  <p className="mt-1 text-xs font-medium text-[#9a8b82]">Tu peux choisir tes réponses ou passer cette étape.</p>
                </div>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block text-sm font-bold text-[#625852] dark:text-white/80">
                  Profession
                  <input value={profession} onChange={(event) => setProfession(event.target.value)} placeholder="Ta profession (facultatif)" className="mt-2 w-full min-w-0 rounded-xl border border-[#dfd2c6] bg-[#f8f9fd] px-4 py-3 text-sm font-normal outline-none focus:border-[#ec3b78] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white" />
                </label>
                <label className="block text-sm font-bold text-[#625852] dark:text-white/80 sm:col-span-2">
                  Bio
                  <textarea value={bio} onChange={(event) => setBio(event.target.value)} rows={3} maxLength={500} placeholder="Présente-toi en quelques mots (facultatif)" className="mt-2 w-full rounded-xl border border-[#dfd2c6] bg-[#f8f9fd] px-4 py-3 text-sm font-normal outline-none focus:border-[#ec3b78] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white" />
                </label>

                <div className="sm:col-span-2">
                  <ChoiceGroup label="Tes passions" options={INTEREST_OPTIONS} selected={interests} onToggle={(value) => setInterests((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value])} />
                </div>
                <div className="sm:col-span-2">
                  <ChoiceGroup label="Langues parlées" options={LANGUAGE_OPTIONS} selected={languages} onToggle={(value) => setLanguages((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value])} />
                </div>
                <div>
                  <ChoiceGroup label="Religion" options={RELIGION_OPTIONS} selected={religion ? [religion] : []} onToggle={(value) => setReligion((current) => current === value ? '' : value)} />
                </div>
                <div>
                  <ChoiceGroup label="Préférences" options={PREFERENCE_OPTIONS} selected={caste ? [caste] : []} onToggle={(value) => setCaste((current) => current === value ? '' : value)} />
                </div>
                <div>
                  <ChoiceGroup label="Situation" options={MARITAL_OPTIONS.map((option) => option.label)} selected={MARITAL_OPTIONS.filter((option) => option.value === maritalStatus).map((option) => option.label)} onToggle={(label) => setMaritalStatus((current) => {
                    const option = MARITAL_OPTIONS.find((item) => item.label === label);
                    return option?.value === current ? '' : option?.value ?? '';
                  })} />
                </div>
                <div>
                  <ChoiceGroup label="Fumeur" options={SMOKING_OPTIONS} selected={smokingHabit ? [smokingHabit] : []} onToggle={(value) => setSmokingHabit((current) => current === value ? '' : value)} />
                </div>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eaf7f4] text-[#1d857a]">
                  <Check size={18} />
                </div>
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#7fe4cb]">Aperçu du profil</p>
                  <h2 className="text-xl font-display text-[#241c18] dark:text-white sm:text-2xl">Ton profil est prêt</h2>
                </div>
              </div>

              <div className="overflow-hidden rounded-[28px] border border-[#eadfd5] bg-white shadow-[0_20px_60px_rgba(35,38,55,.12)] dark:border-white/10 dark:bg-[#17181b]">
                <div className="relative aspect-[4/3] max-h-[560px] bg-[#e4e6ed] dark:bg-[#24242c] sm:aspect-[16/9]">
                  {primaryPhoto ? <img src={primaryPhoto} alt={`Photo de ${name}`} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-8xl font-black text-[#9a8b82]">{(name || 'A').charAt(0).toUpperCase()}</div>}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/75 to-transparent" />
                  <div className="absolute inset-x-5 bottom-5 sm:inset-x-7 sm:bottom-7">
                    <h3 className="break-words font-display text-3xl font-bold tracking-[-0.04em] text-white sm:text-4xl">{name || 'Ton profil'}{birthdate ? `, ${age}` : ''}</h3>
                    <p className="mt-2 flex items-center gap-1.5 text-sm text-white/80"><MapPin size={15} className="shrink-0" />{cityName || 'Localisation non renseignée'}</p>
                    {gender && <span className="mt-3 inline-flex rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white backdrop-blur">{gender}</span>}
                  </div>
                </div>

                <main className="space-y-7 p-5 sm:p-7">
                  <section>
                    <h3 className="flex items-center gap-2 text-lg font-extrabold text-[#241c18] dark:text-white"><MessageCircle size={19} className="text-[#ec1689]" />À propos</h3>
                    <p className="mt-3 whitespace-pre-line text-sm leading-7 text-[#626779] dark:text-white/75">{bio.trim() || 'Tu n’as pas encore ajouté de description.'}</p>
                  </section>

                  <section>
                    <h3 className="flex items-center gap-2 text-lg font-extrabold text-[#241c18] dark:text-white"><span className="text-xl text-amber-500">✦</span>Centres d’intérêt</h3>
                    {interests.length ? <div className="mt-3 flex flex-wrap gap-2">{interests.map((interest) => <span key={interest} className="rounded-full border border-[#dfe1e8] bg-[#f0f1f5] px-3.5 py-2 text-xs font-semibold text-[#3e414d] dark:border-white/15 dark:bg-white/[0.08] dark:text-white/85">{interest}</span>)}</div> : <p className="mt-3 text-sm text-[#747888] dark:text-white/55">Aucun centre d’intérêt renseigné.</p>}
                  </section>

                  <section>
                    <h3 className="flex items-center gap-2 text-lg font-extrabold text-[#241c18] dark:text-white"><ClipboardList size={19} className="text-[#ec1689]" />Informations</h3>
                    <div className="mt-2 divide-y divide-[#e5e6ec] dark:divide-white/10">{[
                      { label: 'Genre', value: gender, Icon: Users },
                      { label: 'Profession', value: profession, Icon: Briefcase },
                      { label: 'Religion', value: religion, Icon: BookOpen },
                      { label: 'Préférences', value: caste, Icon: Heart },
                      { label: 'Situation', value: MARITAL_OPTIONS.find((option) => option.value === maritalStatus)?.label ?? '', Icon: Heart },
                      { label: 'Langues', value: languages.join(', '), Icon: Languages },
                      { label: 'Tabac', value: smokingHabit, Icon: Cigarette },
                    ].filter(({ value }) => Boolean(value)).map(({ label, value, Icon }) => <div key={label} className="flex min-w-0 items-center gap-3 py-4"><Icon size={19} className="shrink-0 text-[#d72d7a] dark:text-[#ec3b91]" /><span className="min-w-0 flex-1 text-sm text-[#666a78] dark:text-white/65">{label}</span><span className="max-w-[58%] break-words text-right text-sm font-bold text-[#262733] dark:text-white/90">{value}</span></div>)}</div>
                  </section>
                </main>
              </div>
            </div>
          )}
        </div>

        {message && (
          <div className="mt-6 rounded-2xl border border-[#f2bdcc] bg-[#fff0f3] px-4 py-3 text-sm text-[#a82455] dark:border-[#ffb4d0] dark:bg-[#2a151d] dark:text-[#ffd9e7]">
            {message}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-4 sm:mt-8 sm:flex-row sm:items-center sm:justify-end">
          <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:gap-3">
            {step > 0 && step < 5 && (
              <button
                type="button"
                onClick={prevStep}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-[#dfd2c6] bg-[#f8f9fd] px-5 py-3 text-sm font-bold text-[#625852] transition hover:border-[#ec3b78] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white dark:hover:border-white/20 sm:w-auto"
              >
                <ArrowLeft size={16} />
                Retour
              </button>
            )}

            {(step === 3 || step === 4) && (
              <button
                type="button"
                onClick={skipStep}
                disabled={loading}
                className="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-[#dfd2c6] bg-white px-5 py-3 text-sm font-bold text-[#756960] transition hover:border-[#ec3b78] dark:border-white/10 dark:bg-[#1d1f24] dark:text-white/70 sm:w-auto"
              >
                Passer
              </button>
            )}

            <button
              type="button"
              onClick={nextStep}
              disabled={loading || !stepReady}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#ec3b78] to-[#ff7ab3] px-6 py-3 text-sm font-extrabold text-white shadow-lg shadow-[#ff3e81]/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              {step === 5 ? 'Terminer' : step === 4 ? 'Continuer' : 'Suivant'}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
