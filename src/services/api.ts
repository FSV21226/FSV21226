import type {
  CatalogItem,
  HlsSource,
  OmdbData,
  Profile,
  ProgressLecture,
  TmdbDetails,
  TmdbBackdrop,
  TmdbRankingItem,
  User,
} from '../types'
import { API_BASE_URL } from './config'

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${url}`, {
    credentials: 'include',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message =
      typeof data.erreur === 'string'
        ? data.erreur
        : typeof data.error === 'string'
          ? data.error
          : `Erreur serveur (${response.status})`
    throw new Error(message)
  }
  return data as T
}

export async function loadCatalog() {
  return request<{ series: CatalogItem[] }>('/api/catalog')
}

export async function loadDetail(identifier: string) {
  return request<CatalogItem>(`/api/series/${encodeURIComponent(identifier)}`)
}

export async function searchPublic(query: string) {
  return request<{ results: CatalogItem[] }>(
    `/api/search-public?q=${encodeURIComponent(query)}`,
  )
}

export async function importSearchResult(tmdbId: number, type: string) {
  return request<{ item: CatalogItem }>('/api/search-public/import', {
    method: 'POST',
    body: JSON.stringify({ tmdbId, type }),
  })
}

export async function loadTmdbDetails(type: 'film' | 'serie', tmdbId: number) {
  const apiType = type === 'film' ? 'movie' : 'tv'
  return request<TmdbDetails>(`/api/tmdb/details/${apiType}/${tmdbId}`)
}

export async function loadTmdbRankings(
  mediaType: 'movie' | 'tv',
  types: Array<'trending' | 'popular' | 'top-rated'>,
) {
  return request<{
    rankings: Record<string, TmdbRankingItem[]>
    unavailable?: boolean
  }>(
    `/api/tmdb/rankings?mediaType=${mediaType}&types=${types.join(',')}`,
  )
}

export async function loadTmdbBackdrop(
  mediaType: 'movie' | 'tv',
  tmdbId: number,
) {
  return request<TmdbBackdrop>(
    `/api/tmdb/backdrop/${mediaType}/${tmdbId}`,
  )
}

export async function loadOmdb(serieId: string) {
  return request<OmdbData>(`/api/omdb/serie/${encodeURIComponent(serieId)}`)
}

export async function loadHlsSources(params: {
  title: string
  tmdbId?: number
  season?: number
  episode?: number
}) {
  const query = new URLSearchParams({ title: params.title })
  if (params.tmdbId) query.set('tmdbId', String(params.tmdbId))
  if (params.season) query.set('season', String(params.season))
  if (params.episode) query.set('episode', String(params.episode))
  return request<{
    success: boolean
    sources: HlsSource[]
    diagnostic?: string
  }>(`/api/hls-sources?${query.toString()}`)
}

export async function extractVideoLink(query: string) {
  return request<{
    success: boolean
    videoLink?: string
    sourceUrl?: string
    source?: string
  }>('/api/get-video-link', {
    method: 'POST',
    body: JSON.stringify({ query }),
  })
}

export async function loadFrembedSource(params: {
  tmdbId: number
  season?: number
  episode?: number
}) {
  const query = new URLSearchParams({ tmdbId: String(params.tmdbId) })
  if (params.season !== undefined) query.set('season', String(params.season))
  if (params.episode !== undefined) query.set('episode', String(params.episode))
  return request<{
    success: boolean
    source: {
      provider: string
      language: string
      quality: string
    } | null
  }>(`/api/frembed-source?${query.toString()}`)
}

export async function authMe() {
  return request<{ user: User }>('/api/auth/me')
}

export async function authLogin(email: string, motDePasse: string) {
  return request<{ user: User }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, motDePasse }),
  })
}

export async function authRegister(email: string, motDePasse: string) {
  return request<{ user: User }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, motDePasse }),
  })
}

export async function authLogout() {
  await request<unknown>('/api/auth/logout', { method: 'POST' })
}

export async function changePassword(
  ancienMotDePasse: string,
  nouveauMotDePasse: string,
) {
  return request<{ ok: boolean }>('/api/auth/password', {
    method: 'PUT',
    body: JSON.stringify({ ancienMotDePasse, nouveauMotDePasse }),
  })
}

export async function loadProfiles() {
  return request<Profile[]>('/api/account/profiles')
}

export async function createProfile(name: string, avatar: string) {
  return request<Profile>('/api/account/profiles', {
    method: 'POST',
    body: JSON.stringify({ name, avatar }),
  })
}

export async function deleteProfile(id: number) {
  return request<{ success: boolean }>(`/api/account/profiles/${id}`, {
    method: 'DELETE',
  })
}

export async function loadSettings() {
  return request<{
    selected_profile_id: number | null
    notifications: boolean
    privacy_mode: 'standard' | 'minimal'
  }>('/api/account/settings')
}

export async function saveSettings(settings: {
  selectedProfileId: number | null
  notifications: boolean
  privacyMode: 'standard' | 'minimal'
}) {
  return request('/api/account/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  })
}

export async function loadProgress(profileId: string) {
  return request<{ lectures: ProgressLecture[] }>(
    `/api/progress?profileId=${encodeURIComponent(profileId)}`,
  )
}

export async function saveProgress(
  profileId: string,
  lecture: ProgressLecture,
) {
  return request<{ lectures: ProgressLecture[] }>('/api/progress/item', {
    method: 'PUT',
    body: JSON.stringify({ profileId, lecture }),
  })
}

export type Comment = {
  id: string
  episodeId: string
  pseudo: string
  texte: string
  date: string
}

export async function loadComments(episodeId: string) {
  return request<Comment[]>(
    `/api/episodes/${encodeURIComponent(episodeId)}/commentaires`,
  )
}

export async function postComment(
  episodeId: string,
  pseudo: string,
  texte: string,
) {
  return request<Comment>(
    `/api/episodes/${encodeURIComponent(episodeId)}/commentaires`,
    {
      method: 'POST',
      body: JSON.stringify({ pseudo, texte }),
    },
  )
}

export async function deleteAccount() {
  return request<{ success: boolean }>('/api/account', { method: 'DELETE' })
}
