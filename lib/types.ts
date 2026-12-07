export type Profile = {
  id: string;
  user_id: string | null;
  display_name: string;
  age: number;
  city: string;
  bio: string;
  photo_url: string;
  interests: string[];
  profession: string;
  is_verified: boolean;
  is_active?: boolean;
  is_featured: boolean;
  created_at: string;
  gender?: string | null;
  birthdate?: string | null;
  zone?: string | null;
  avatar_urls?: string[];
  is_online?: boolean;
  show_age?: boolean;
  show_online_status?: boolean;
  show_distance?: boolean;
  blur_profile_photo?: boolean;
  is_premium?: boolean;
  last_seen_at?: string | null;
  height?: number | null;
  profile_status?: 'pending' | 'verified' | 'completed' | null;
  onboarding_completed?: boolean | null;
  languages?: string[];
  religion?: string | null;
  caste?: string | null;
  marital_status?: string | null;
  smoking_habit?: string | null;
  lat?: number | null;
  lng?: number | null;
};

export type EventItem = {
  id: string;
  title: string;
  description: string;
  location: string;
  event_date: string;
  price_fcfa: number;
  capacity: number;
  image_url: string;
  category: string;
  is_featured: boolean;
};

export type Testimonial = {
  id: string;
  author_name: string;
  author_photo: string;
  couple_photo: string;
  story: string;
  city: string;
  relationship_duration: string;
};

export type Conversation = {
  id: string;
  user_a: string;
  user_b: string;
  created_at: string;
  updated_at?: string | null;
  kind?: 'match' | 'direct';
  last_message?: string | null;
  unread_count_user_1?: number;
  unread_count_user_2?: number;
};

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  receiver_id?: string;
  content: string;
  is_read?: boolean;
  created_at: string;
  deleted_for_sender?: boolean;
  deleted_for_receiver?: boolean;
  deleted_for_everyone_at?: string | null;
};

export type Story = {
  id: string;
  user_id: string;
  media_url: string;
  media_type: 'image' | 'video';
  caption?: string;
  created_at: string;
  expires_at: string;
  is_active: boolean;
};
