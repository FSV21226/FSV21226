export type User = {
  id: string
  email: string
}

export type Profile = {
  id?: number
  name: string
  avatar?: string
}

export type CatalogItem = {
  id: string
  titre?: string
  type?: string
  date?: string
  genres?: string[]
  miniature?: string
  backdrop?: string
  affiche?: string
  carrousel?: string
  note?: number
  vote_average?: number
  classification?: string
  slug?: string
  isLocal?: boolean
  source?: string
  tmdbId?: number
  tmdbType?: string
  synopsis?: string
  videoUrl?: string
  sources?: HlsSource[]
  saisons?: Season[]
}

export type MediaItem = {
  id: string
  title: string
  type: 'Série' | 'Film'
  year: string
  rating: string
  genre: string
  genres?: string[]
  image: string
  backdrop?: string
  slug: string
  tmdbId?: number
  tmdbType?: string
  progress?: number
  isLocal?: boolean
  source?: string
}

export type TmdbRankingItem = {
  id: number
  type: 'film' | 'serie'
  titre: string
  date: string
  synopsis: string
  poster: string
  backdrop: string
  note: number | null
  tmdbId: number
}

export type TmdbBackdrop = {
  backdrop: string
  width: number
  height: number
  source: 'fanart.tv'
}

export type Episode = {
  id?: string
  titre?: string
  numero?: number
  synopsis?: string
  miniature?: string
  videoUrl?: string
  sources?: HlsSource[]
}

export type Season = {
  id?: string
  numero?: number
  poster?: string
  sources?: HlsSource[]
  episodes?: Episode[]
}

export type HlsSource = {
  id?: string
  label?: string
  url: string
  type?: string
}

export type TmdbDetails = {
  id: number
  type: 'film' | 'serie'
  title: string
  originalTitle?: string
  tagline?: string
  overview?: string
  releaseDate?: string
  runtime?: number
  rating?: number
  voteCount?: number
  certification?: string
  status?: string
  originalLanguage?: string
  genres?: string[]
  director?: string
  cast?: Array<{ id: number; name: string; character?: string; photo?: string }>
  productionCompanies?: string[]
  productionCountries?: string[]
  spokenLanguages?: string[]
  seasons?: number
  episodes?: number
  backdrop?: string
  poster?: string
  images?: string[]
  videos?: Array<{ key: string; name: string; type: string; official?: boolean }>
  keywords?: string[]
  imdbId?: string
  tmdbUrl?: string
}

export type OmdbData = {
  imdbData?: {
    Title?: string
    Plot?: string
    imdbRating?: string
    imdbVotes?: string
    Rated?: string
    Runtime?: string
    Genre?: string
    Actors?: string
    Director?: string
    Awards?: string
  }
  imdbId?: string
}

export type ProgressLecture = {
  serieId: string
  title?: string
  season?: number
  episode?: number
  position?: number
  duration?: number
  timestamp?: number
}
