import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Menu,
  Play,
  Search,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react'
import AuthModal from './components/AuthModal'
import DetailPage from './components/DetailPage'
import {
  authMe,
  importSearchResult,
  loadCatalog,
  loadHlsSources,
  loadProgress,
  loadTmdbBackdrop,
  loadTmdbDetails,
  loadTmdbRankings,
  searchPublic,
} from './services/api'
import type {
  CatalogItem,
  MediaItem,
  ProgressLecture,
  TmdbRankingItem,
  User,
} from './types'

const navItems = ['Accueil', 'Séries', 'Films', 'Nouveautés']
const HERO_FILM_IDS = [
  936075,
  1184918,
  1226863,
  1480382,
  823219,
  447365,
  1087192,
  930094,
  1242898,
  911430,
  976893,
  931285,
  1010581,
  858024,
  1084242,
]

function slugify(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase()
}

function getBrowseType() {
  if (window.location.pathname === '/series') return 'Série'
  if (window.location.pathname === '/movies') return 'Film'
  return null
}

function getNavHref(item: string) {
  if (item === 'Accueil') return '/'
  if (item === 'Séries') return '/series'
  if (item === 'Films') return '/movies'
  return window.location.pathname === '/' ? '#catalogue' : '/#catalogue'
}

function mapCatalogItem(item: CatalogItem): MediaItem | null {
  if (!item.titre || !item.miniature) return null
  const isMovie = item.type?.toLowerCase() === 'film'
  const ratingValue = item.classification || item.note || item.vote_average
  return {
    id: item.id,
    title: item.titre,
    type: isMovie ? 'Film' : 'Série',
    year: item.date?.slice(0, 4) || '—',
    rating: typeof ratingValue === 'string' ? ratingValue : 'Tous publics',
    genre: item.genres?.[0] || 'Catalogue',
    genres: item.genres,
    image: item.miniature,
    backdrop: item.backdrop,
    slug: item.slug || slugify(item.titre),
    tmdbId: item.tmdbId,
    tmdbType: item.tmdbType,
    isLocal: item.isLocal,
    source: item.source,
  }
}

  function BrowsePage({
    type,
    catalog,
    topRows,
    onOpen,
  }: {
    type: 'Série' | 'Film'
    catalog: MediaItem[]
    topRows: Array<{ title: string; subtitle: string; items: MediaItem[] }>
    onOpen: (item: MediaItem) => void
  }) {
    const isMovie = type === 'Film'
    const selectedTopRows = topRows.filter((row) =>
      isMovie
        ? row.title === 'Top films du moment' ||
          row.title === 'Films les mieux notés'
        : row.title === 'Top séries du moment' ||
          row.title === 'Séries les mieux notées',
    )
    const genreRows = useMemo(() => {
      const selected = catalog.filter((item) => item.type === type)
      const counts = new Map<string, number>()
      selected.forEach((item) =>
        (item.genres || [item.genre]).forEach((genre) =>
          counts.set(genre, (counts.get(genre) || 0) + 1),
        ),
      )
      return [...counts.keys()]
        .sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0))
        .map((genre) => ({
          title: genre,
          subtitle: `${isMovie ? 'Films' : 'Séries'} à découvrir dans l’univers ${genre}.`,
          items: selected
            .filter((item) => (item.genres || [item.genre]).includes(genre))
            .sort(
              (a, b) =>
                Number(b.rating) - Number(a.rating) ||
                Number(b.year) - Number(a.year),
            ),
        }))
    }, [catalog, isMovie, type])
    return (
      <div className="mx-auto max-w-[1440px] px-5 pb-16 pt-28 sm:px-8 lg:px-10">
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.22em] text-[#36d6eb]">
          Catalogue
        </p>
        <h1 className="text-4xl font-black tracking-tight text-white sm:text-6xl">
          {isMovie ? 'Films' : 'Séries'}
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-zinc-400 sm:text-base">
          {isMovie
            ? 'Découvrez les films du catalogue, les tendances TMDB et les genres.'
            : 'Découvrez les séries du catalogue, les tendances TMDB et les genres.'}
        </p>
        {selectedTopRows.map((row) => (
          <MediaRow
            key={row.title}
            title={row.title}
            subtitle={row.subtitle}
            items={row.items}
            onOpen={onOpen}
          />
        ))}
        {genreRows.map((row) => (
          <MediaRow
            key={row.title}
            title={row.title}
            subtitle={row.subtitle}
            items={row.items}
          />
        ))}
      </div>
    )
  }

function mapTmdbRankingItem(item: TmdbRankingItem): MediaItem {
  const isMovie = item.type === 'film'
  return {
    id: `tmdb-${item.type}-${item.tmdbId}`,
    title: item.titre,
    type: isMovie ? 'Film' : 'Série',
    year: item.date?.slice(0, 4) || '—',
    rating: item.note ? item.note.toFixed(1) : 'Tous publics',
    genre: 'TMDB',
    image: item.poster,
    backdrop: item.backdrop,
    slug: `tmdb-${item.tmdbId}`,
    tmdbId: item.tmdbId,
    tmdbType: isMovie ? 'movie' : 'tv',
    isLocal: false,
    source: 'tmdb',
  }
}

function Logo() {
  return (
    <a href="/" className="flex items-center gap-2" aria-label="FirstSeries accueil">
      <span className="grid h-8 w-8 place-items-center rounded-md bg-[#36d6eb] text-black">
        <Play size={17} fill="currentColor" />
      </span>
      <span className="text-lg font-black tracking-tight text-white">
        FIRST<span className="text-[#36d6eb]">SERIES</span>
      </span>
    </a>
  )
}

function SkeletonBlock({ className }: { className: string }) {
  return (
    <div
      className={`animate-pulse rounded-md bg-zinc-800/70 ${className}`}
      aria-hidden="true"
    />
  )
}

function HeroSkeleton() {
  return (
    <div className="relative min-h-[610px] overflow-hidden bg-zinc-950 sm:min-h-[650px]">
      <div className="absolute inset-0 bg-gradient-to-r from-black via-zinc-950 to-zinc-900" />
      <div className="relative mx-auto min-h-[610px] max-w-[1440px] px-5 sm:min-h-[650px] sm:px-8 lg:px-10">
        <div className="absolute inset-x-5 bottom-16 max-w-xl sm:inset-x-8 sm:bottom-20 lg:inset-x-10">
          <SkeletonBlock className="h-4 w-56" />
          <SkeletonBlock className="mt-6 h-14 w-full max-w-md sm:h-20" />
          <SkeletonBlock className="mt-4 h-5 w-72" />
          <div className="mt-8 flex gap-3">
            <SkeletonBlock className="h-12 w-48" />
            <SkeletonBlock className="h-12 w-44" />
          </div>
        </div>
      </div>
    </div>
  )
}

function CatalogSkeleton() {
  return (
    <div className="py-8 sm:py-11" aria-label="Chargement du catalogue">
      {[0, 1, 2].map((row) => (
        <div key={row} className="mb-10">
          <SkeletonBlock className="h-7 w-52" />
          <SkeletonBlock className="mt-3 h-4 w-80 max-w-full" />
          <div className="mt-6 flex gap-3 overflow-hidden">
            {Array.from({ length: 7 }, (_, index) => (
              <div key={index} className="w-[150px] flex-none sm:w-[170px] lg:w-[185px]">
                <SkeletonBlock className="aspect-[2/3] w-full" />
                <SkeletonBlock className="mt-2 h-4 w-4/5" />
                <SkeletonBlock className="mt-2 h-3 w-3/5" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function SearchResultCard({
  result,
  onOpen,
}: {
  result: CatalogItem
  onOpen: (result: CatalogItem) => void
}) {
  const [imageFailed, setImageFailed] = useState(false)
  const image =
    (typeof result.miniature === 'string' && result.miniature) ||
    (typeof result.backdrop === 'string' && result.backdrop) ||
    (typeof result.affiche === 'string' && result.affiche) ||
    ''
  const isTmdb = result.source === 'tmdb'
  return (
    <button
      type="button"
      onClick={() => onOpen(result)}
      className="overflow-hidden rounded-lg border border-zinc-900 bg-zinc-950 text-left hover:border-zinc-700"
    >
      {image && !imageFailed ? (
        <img
          src={image}
          alt=""
          onError={() => setImageFailed(true)}
          className="aspect-[16/9] w-full object-cover"
        />
      ) : (
        <div className="relative aspect-[16/9] overflow-hidden bg-gradient-to-br from-[#18363b] via-zinc-900 to-[#4a2d13]">
          <div className="absolute inset-0 opacity-40 bg-[radial-gradient(circle_at_30%_20%,#36d6eb,transparent_35%),radial-gradient(circle_at_80%_80%,#f59e0b,transparent_30%)]" />
          <div className="absolute inset-0 flex items-center justify-center px-5 text-center">
            <span className="line-clamp-3 text-lg font-black leading-tight text-white/90">
              {result.titre}
            </span>
          </div>
          {isTmdb && (
            <span className="absolute bottom-2 left-2 rounded bg-black/65 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-[#36d6eb]">
              TMDB
            </span>
          )}
        </div>
      )}
      <span className="block p-3">
        <strong className="block text-sm text-white">{result.titre}</strong>
        <small className="text-xs text-zinc-500">
          {isTmdb ? 'TMDB · Ajouter au catalogue' : 'Catalogue'}
        </small>
      </span>
    </button>
  )
}

function MediaCard({
  item,
  index,
  variant = 'row',
  onOpen,
}: {
  item: MediaItem
  index: number
  variant?: 'row' | 'grid'
  onOpen?: (item: MediaItem) => void
}) {
  const detailUrl = `/${item.type === 'Film' ? 'movies' : 'series'}/${item.slug}`
  return (
    <motion.article
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.45, delay: (index % 4) * 0.06 }}
      className={
        variant === 'row'
          ? 'group w-[150px] flex-none snap-start sm:w-[170px] lg:w-[185px]'
          : 'group w-full'
      }
    >
      <a
        href={detailUrl}
        onClick={(event) => {
          if (!onOpen) return
          event.preventDefault()
          onOpen(item)
        }}
        className="relative block aspect-[2/3] w-full overflow-hidden rounded-md bg-zinc-900 text-left"
        aria-label={`Voir ${item.title}`}
      >
        <img
          src={item.image}
          alt=""
          className="h-full w-full object-cover transition duration-300 ease-out group-hover:scale-[1.025]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
        <div className="absolute inset-0 grid place-items-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-[#36d6eb]/95 text-black">
            <Play size={16} fill="currentColor" />
          </span>
        </div>
        {item.progress !== undefined && (
          <div className="absolute inset-x-3 bottom-3">
            <div className="h-1 overflow-hidden rounded-full bg-white/25">
              <div className="h-full bg-[#36d6eb]" style={{ width: `${item.progress}%` }} />
            </div>
          </div>
        )}
      </a>
      <div className="mt-2 flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="block truncate text-sm font-semibold text-white transition group-hover:text-[#36d6eb]">
            {item.title}
          </h3>
          <p className="mt-1 truncate text-[11px] text-zinc-500">
            {item.type} · {item.year} · {item.genre}
          </p>
        </div>
        <span className="shrink-0 rounded border border-zinc-700 px-1.5 py-0.5 text-[9px] font-semibold text-zinc-400">
          {item.rating}
        </span>
      </div>
    </motion.article>
  )
}

function MediaRow({
  title,
  subtitle,
  items,
  onOpen,
}: {
  title: string
  subtitle?: string
  items: MediaItem[]
  onOpen?: (item: MediaItem) => void
}) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const scroll = (direction: number) =>
    container?.scrollBy({ left: direction * 680, behavior: 'smooth' })
  return (
    <section className="py-6 sm:py-8">
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
        </div>
        <div className="hidden gap-2 sm:flex">
          <button
            type="button"
            onClick={() => scroll(-1)}
            className="grid h-9 w-9 place-items-center rounded-full border border-zinc-800 text-zinc-400 hover:text-white"
            aria-label={`Défiler ${title} vers la gauche`}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onClick={() => scroll(1)}
            className="grid h-9 w-9 place-items-center rounded-full border border-zinc-800 text-zinc-400 hover:text-white"
            aria-label={`Défiler ${title} vers la droite`}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div
        ref={setContainer}
        className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto overflow-y-hidden overscroll-x-contain pb-3"
      >
        {items.map((item, index) => (
          <MediaCard key={item.id} item={item} index={index} onOpen={onOpen} />
        ))}
      </div>
    </section>
  )
}

function getDetailIdentifier() {
  const match = window.location.pathname.match(/^\/(?:series|movies)\/([^/?#]+)/)
  return match ? decodeURIComponent(match[1]) : null
}

function App() {
  const detailIdentifier = getDetailIdentifier()
  const browseType = getBrowseType()
  const [catalog, setCatalog] = useState<MediaItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [searchResults, setSearchResults] = useState<CatalogItem[]>([])
  const [activeFilter, setActiveFilter] = useState('Tous')
  const [user, setUser] = useState<User | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [progress, setProgress] = useState<ProgressLecture[]>([])
  const [topRows, setTopRows] = useState<
    Array<{ title: string; subtitle: string; items: MediaItem[] }>
  >([])
  const [topLoadError, setTopLoadError] = useState('')
  const [openError, setOpenError] = useState('')
  const [featuredBackdrop, setFeaturedBackdrop] = useState('')
  const [heroItems, setHeroItems] = useState<MediaItem[]>([])
  const [heroIndex, setHeroIndex] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const data = await loadCatalog()
        const mapped = (data.series || [])
          .map(mapCatalogItem)
          .filter(
            (item): item is MediaItem & { progress: number } => item !== null,
          )
        setCatalog(mapped)
      } catch (error) {
        setLoadError(error instanceof Error ? error.message : 'Catalogue indisponible')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    void authMe()
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
    return () => controller.abort()
  }, [])

  useEffect(() => {
    void Promise.allSettled([
      loadTmdbRankings('movie', ['trending', 'top-rated']),
      loadTmdbRankings('tv', ['trending', 'top-rated']),
    ]).then(([movieResponse, tvResponse]) => {
      const movieData =
        movieResponse.status === 'fulfilled' ? movieResponse.value : null
      const tvData =
        tvResponse.status === 'fulfilled' ? tvResponse.value : null
      const unavailable: string[] = []

      if (!movieData || movieData.unavailable) unavailable.push('films')
      if (!tvData || tvData.unavailable) unavailable.push('séries')

      const rows = [
        {
          title: 'Top films du moment',
          subtitle: 'Les tendances TMDB qui bougent chaque semaine.',
          items: (movieData?.rankings.trending || [])
            .map(mapTmdbRankingItem)
            .slice(0, 20),
        },
        {
          title: 'Top séries du moment',
          subtitle: 'Les séries les plus suivies cette semaine.',
          items: (tvData?.rankings.trending || [])
            .map(mapTmdbRankingItem)
            .slice(0, 20),
        },
        {
          title: 'Films les mieux notés',
          subtitle: 'Les favoris du public selon TMDB.',
          items: (movieData?.rankings['top-rated'] || [])
            .map(mapTmdbRankingItem)
            .slice(0, 20),
        },
        {
          title: 'Séries les mieux notées',
          subtitle: 'Les séries les mieux évaluées selon TMDB.',
          items: (tvData?.rankings['top-rated'] || [])
            .map(mapTmdbRankingItem)
            .slice(0, 20),
        },
      ].filter((row) => row.items.length > 0)

      setTopRows(rows)
      setTopLoadError(
        unavailable.length
          ? `Classements TMDB indisponibles pour ${unavailable.join(' et ')}.`
          : '',
      )
    })
  }, [])

  useEffect(() => {
    if (!user) {
      const localProgress: ProgressLecture[] = []
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index)
        if (!key?.startsWith('firstseries-progress:')) continue
        try {
          localProgress.push(JSON.parse(localStorage.getItem(key) || '{}'))
        } catch {
          // Ignore malformed local progress.
        }
      }
      setProgress(localProgress)
      return
    }
    const profileId = localStorage.getItem('firstseries-profile') || 'default'
    void loadProgress(profileId)
      .then((data) => setProgress(data.lectures))
      .catch(() => setProgress([]))
  }, [user])

  useEffect(() => {
    if (query.trim().length < 2) {
      setSearchResults([])
      return
    }
    const timer = window.setTimeout(() => {
      void searchPublic(query.trim())
        .then((data) => setSearchResults(data.results))
        .catch(() => setSearchResults([]))
    }, 260)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (!searchOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSearchOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [searchOpen])

  const filteredCatalog = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return catalog.filter((item) => {
      const matchesType =
        activeFilter === 'Tous' ||
        (activeFilter === 'Séries' && item.type === 'Série') ||
        (activeFilter === 'Films' && item.type === 'Film')
      const matchesSearch =
        normalized.length === 0 ||
        item.title.toLowerCase().includes(normalized) ||
        item.genre.toLowerCase().includes(normalized)
      return matchesType && matchesSearch
    })
  }, [activeFilter, catalog, query])

  const fallbackHero = useMemo(
    () =>
      HERO_FILM_IDS.map((tmdbId) =>
        catalog.find((item) => item.tmdbId === tmdbId),
      ).find((item): item is MediaItem => Boolean(item)) || null,
    [catalog],
  )
  const heroCandidates = useMemo(
    () =>
      HERO_FILM_IDS.map((tmdbId) =>
        catalog.find((item) => item.tmdbId === tmdbId),
      ).filter((item): item is MediaItem => Boolean(item)),
    [catalog],
  )
  const heroItem = heroItems[heroIndex] || fallbackHero

  useEffect(() => {
    let active = true
    if (!heroCandidates.length) {
      setHeroItems([])
      return () => {
        active = false
      }
    }
    void Promise.allSettled(
      heroCandidates.map(async (item) => {
        const result = await loadHlsSources({
          title: item.title,
          tmdbId: item.tmdbId,
        })
        return result.sources?.length ? item : null
      }),
    ).then((responses) => {
      if (!active) return
      setHeroItems(
        responses
          .filter(
            (
              response,
            ): response is PromiseFulfilledResult<MediaItem | null> =>
              response.status === 'fulfilled',
          )
          .map((response) => response.value)
          .filter((item): item is MediaItem => Boolean(item)),
      )
      setHeroIndex(0)
    })
    return () => {
      active = false
    }
  }, [heroCandidates])

  useEffect(() => {
    if (heroItems.length < 2) return
    const timer = window.setInterval(() => {
      setHeroIndex((index) => (index + 1) % heroItems.length)
    }, 7000)
    return () => window.clearInterval(timer)
  }, [heroItems.length])

  useEffect(() => {
    let active = true
    if (!heroItem) {
      setFeaturedBackdrop('')
      return () => {
        active = false
      }
    }
    setFeaturedBackdrop(heroItem.backdrop || '')
    if (!heroItem.tmdbId) {
      setFeaturedBackdrop(heroItem.image)
      return () => {
        active = false
      }
    }

    const mediaType = heroItem.type === 'Film' ? 'movie' : 'tv'
    void Promise.allSettled([
      loadTmdbBackdrop(mediaType, heroItem.tmdbId),
      loadTmdbDetails(
        heroItem.type === 'Film' ? 'film' : 'serie',
        heroItem.tmdbId,
      ),
    ]).then(([fanartResponse, detailsResponse]) => {
      if (!active) return
      const fanart =
        fanartResponse.status === 'fulfilled' ? fanartResponse.value.backdrop : ''
      const tmdb =
        detailsResponse.status === 'fulfilled'
          ? detailsResponse.value.backdrop
          : ''
      setFeaturedBackdrop(fanart || tmdb || heroItem.backdrop || heroItem.image)
    })

    return () => {
      active = false
    }
  }, [heroItem])
  const continueWatching = useMemo(
    () =>
      progress
        .flatMap((lecture) => {
          const item = catalog.find((entry) => entry.id === lecture.serieId)
          if (!item) return []
          const percentage =
            lecture.duration && lecture.position
              ? Math.min(100, Math.round((lecture.position / lecture.duration) * 100))
              : 0
          return [{ ...item, progress: percentage }]
        })
        .slice(0, 6),
    [catalog, progress],
  )
  const themeRows = useMemo(() => {
    const preferred = [
      'Action',
      'Comédie',
      'Drame',
      'Science-Fiction',
      'Animation',
      'Thriller',
      'Aventure',
      'Fantastique',
    ]
    const counts = new Map<string, number>()
    catalog.forEach((item) => {
      const genres = item.genres || [item.genre]
      genres.forEach((genre) => {
        counts.set(genre, (counts.get(genre) || 0) + 1)
      })
    })
    const orderedGenres = [
      ...preferred.filter((genre) => counts.has(genre)),
      ...[...counts.keys()]
        .filter((genre) => !preferred.includes(genre))
        .sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0)),
    ]

    return orderedGenres.slice(0, 5).map((genre) => ({
      title: genre,
      subtitle: `Films et séries à découvrir dans l’univers ${genre}.`,
      items: catalog
        .filter((item) => (item.genres || [item.genre]).includes(genre))
        .sort(
          (a, b) =>
            Number(b.rating) - Number(a.rating) ||
            Number(b.year) - Number(a.year),
        )
        .slice(0, 20),
    }))
  }, [catalog])

  const openTmdbItem = async (item: MediaItem) => {
    setOpenError('')
    try {
      if (!item.tmdbId) throw new Error('Identifiant TMDB manquant')
      const imported = await importSearchResult(
        item.tmdbId,
        item.type === 'Film' ? 'film' : 'serie',
      )
      const mapped = mapCatalogItem(imported.item)
      if (!mapped) throw new Error('Impossible de préparer ce contenu')
      window.location.href = `/${mapped.type === 'Film' ? 'movies' : 'series'}/${mapped.slug}`
    } catch (error) {
      setOpenError(
        error instanceof Error ? error.message : 'Impossible d’ouvrir ce contenu',
      )
    }
  }

  const openSearchResult = async (item: CatalogItem) => {
    let target = item
    if (!item.isLocal && item.tmdbId) {
      const imported = await importSearchResult(item.tmdbId, item.type || 'serie')
      target = imported.item
    }
    const mapped = mapCatalogItem(target)
    if (mapped) {
      window.location.href = `/${mapped.type === 'Film' ? 'movies' : 'series'}/${mapped.slug}`
    }
  }

  if (detailIdentifier) {
    return (
      <>
        <DetailPage
          identifier={detailIdentifier}
          user={user}
          onBack={() => {
            window.location.href = '/'
          }}
        />
        <AuthModal
          open={authOpen}
          user={user}
          onClose={() => setAuthOpen(false)}
          onAuthenticated={setUser}
        />
      </>
    )
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-black text-zinc-200">
      <header className="fixed inset-x-0 top-0 z-50 border-b border-white/5 bg-black/80 backdrop-blur-xl">
        <div className="mx-auto flex h-[72px] max-w-[1440px] items-center justify-between px-5 sm:px-8 lg:px-10">
          <Logo />
          <nav className="hidden items-center gap-8 lg:flex" aria-label="Navigation principale">
            {navItems.map((item, index) => (
              <a
                key={item}
                href={getNavHref(item)}
                className={`text-sm font-medium transition ${
                  index === 0 ? 'text-white' : 'text-zinc-500 hover:text-white'
                }`}
              >
                {item}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen((value) => !value)}
              className="grid h-10 w-10 place-items-center rounded-full text-zinc-300 hover:bg-zinc-900 hover:text-white"
              aria-label="Rechercher"
            >
              <Search size={21} />
            </button>
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="hidden h-10 items-center gap-2 rounded-md border border-zinc-700 px-4 text-sm font-semibold text-white sm:flex"
            >
              <UserRound size={17} />
              {user ? user.email.split('@')[0] : 'Se connecter'}
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((value) => !value)}
              className="grid h-10 w-10 place-items-center rounded-full text-zinc-300 lg:hidden"
              aria-label="Ouvrir le menu"
            >
              {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
        {createPortal(
          searchOpen ? (
            <div
              key="search-overlay"
              className="fixed inset-0 z-[9999] overflow-y-auto bg-black px-5 py-6 sm:px-8 lg:px-10"
            >
              <div className="mx-auto max-w-[1440px]">
                <div className="flex items-center gap-3">
                  <div className="flex h-14 min-w-0 flex-1 items-center gap-3 rounded-lg border border-zinc-700 bg-zinc-950 px-4">
                  <Search size={18} className="text-zinc-500" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Rechercher un titre, un genre..."
                    className="h-12 min-w-0 flex-1 bg-transparent text-sm text-white outline-none"
                  />
                  {query && (
                    <button type="button" onClick={() => setQuery('')} aria-label="Effacer">
                      <X size={17} className="text-zinc-500" />
                    </button>
                  )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSearchOpen(false)}
                    className="grid h-14 w-14 shrink-0 place-items-center rounded-lg border border-zinc-800 text-zinc-300 hover:text-white"
                    aria-label="Fermer la recherche"
                  >
                    <X size={24} />
                  </button>
                </div>
                {query.trim().length < 2 ? (
                  <p className="py-20 text-center text-sm text-zinc-500">
                    Saisissez au moins 2 caractères.
                  </p>
                ) : searchResults.length > 0 ? (
                  <div className="grid grid-cols-2 gap-4 py-8 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                    {searchResults.map((result) => (
                      <SearchResultCard
                        key={`${result.tmdbId || result.id}-${result.titre}`}
                        result={result}
                        onOpen={(item) => void openSearchResult(item)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="py-20 text-center text-sm text-zinc-500">
                    Aucun résultat pour « {query} ».
                  </p>
                )}
              </div>
            </div>
          ) : null,
          document.body,
        )}
        <AnimatePresence>
          {menuOpen && (
            <motion.nav
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden border-t border-zinc-900 bg-black px-5 lg:hidden"
            >
              <div className="flex flex-col py-4">
                {navItems.map((item) => (
                  <a
                    key={item}
                    href={getNavHref(item)}
                    onClick={() => setMenuOpen(false)}
                    className="border-b border-zinc-900 py-4 text-sm font-medium text-zinc-300"
                  >
                    {item}
                  </a>
                ))}
                <button
                  type="button"
                  onClick={() => setAuthOpen(true)}
                  className="py-4 text-left text-sm font-medium text-[#36d6eb]"
                >
                  {user ? 'Mon compte' : 'Se connecter'}
                </button>
              </div>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <main>
        {browseType ? (
          <BrowsePage
            type={browseType}
            catalog={catalog}
            topRows={topRows}
            onOpen={(item) => void openTmdbItem(item)}
          />
        ) : (
          <>
        <section id="accueil" className="relative min-h-[610px] overflow-hidden sm:min-h-[650px]">
          {loading ? <HeroSkeleton /> : (
            <>
          {heroItem && (
            <motion.img
              key={heroItem.id}
              initial={{ scale: 1.04, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 1.1 }}
              src={featuredBackdrop || heroItem.backdrop || heroItem.image}
              alt=""
              className="absolute inset-0 h-full w-full object-cover object-[center_35%]"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-black via-black/82 to-black/15" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/15 via-transparent to-black" />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-black/30" />
          <div className="relative mx-auto min-h-[610px] max-w-[1440px] px-5 sm:min-h-[650px] sm:px-8 lg:px-10">
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.7, delay: 0.15 }}
              className="absolute inset-x-5 bottom-16 max-w-xl sm:inset-x-8 sm:bottom-20 lg:inset-x-10"
            >
              <div className="mb-5 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.22em] text-[#36d6eb]">
                <Sparkles size={15} /> 15 films récents · lecture HLS vérifiée
              </div>
              <h1 className="max-w-xl text-4xl font-black leading-[0.95] tracking-[-0.035em] text-white sm:text-6xl">
                {heroItem?.title || 'L’AVENTURE'}
              </h1>
              <p className="mt-6 max-w-xl text-sm leading-6 text-zinc-300 sm:text-base">
                {heroItem
                  ? `${heroItem.genre} · ${heroItem.year} · ${heroItem.type}`
                  : 'Films, séries et univers à découvrir.'}
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                {heroItem ? (
                  <a
                    href={`/${heroItem.type === 'Film' ? 'movies' : 'series'}/${heroItem.slug}`}
                    className="inline-flex h-12 items-center gap-2 rounded-md bg-[#36d6eb] px-6 text-sm font-bold text-black"
                  >
                    <Play size={18} fill="currentColor" /> Commencer à regarder
                  </a>
                ) : null}
                <a
                  href="#catalogue"
                  className="inline-flex h-12 items-center gap-2 rounded-md border border-zinc-600 bg-black/20 px-6 text-sm font-semibold text-white backdrop-blur"
                >
                  Explorer le catalogue <ChevronDown size={17} />
                </a>
              </div>
            </motion.div>
            {heroItems.length > 1 && (
              <div className="absolute bottom-8 right-5 flex items-center gap-3 sm:right-8 lg:right-10">
                <button
                  type="button"
                  onClick={() =>
                    setHeroIndex(
                      (index) =>
                        (index - 1 + heroItems.length) % heroItems.length,
                    )
                  }
                  className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-black/35 text-white backdrop-blur hover:bg-black/60"
                  aria-label="Film précédent"
                >
                  <ChevronLeft size={20} />
                </button>
                <span className="min-w-12 text-center text-xs font-semibold text-zinc-300">
                  {heroIndex + 1} / {heroItems.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setHeroIndex((index) => (index + 1) % heroItems.length)
                  }
                  className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-black/35 text-white backdrop-blur hover:bg-black/60"
                  aria-label="Film suivant"
                >
                  <ChevronRight size={20} />
                </button>
              </div>
            )}
          </div>
            </>
          )}
        </section>

        <div id="catalogue" className="mx-auto max-w-[1440px] px-5 sm:px-8 lg:px-10">
          {loading ? (
            <CatalogSkeleton />
          ) : loadError ? (
            <div className="my-10 rounded-xl border border-red-900/50 bg-red-950/20 px-6 py-8">
              <p className="font-semibold text-red-300">Impossible de charger le catalogue</p>
              <p className="mt-2 text-sm text-red-400/70">{loadError}</p>
            </div>
          ) : (
            <>
              {continueWatching.length > 0 && (
                <MediaRow
                  title="Reprendre la lecture"
                  subtitle="Retrouvez vos histoires là où vous les avez laissées."
                  items={continueWatching}
                />
              )}
              {topLoadError && (
                <div className="mt-8 rounded-lg border border-amber-900/40 bg-amber-950/20 px-5 py-4 text-sm text-amber-300">
                  {topLoadError}
                </div>
              )}
              {openError && (
                <div className="mt-8 rounded-lg border border-red-900/50 bg-red-950/20 px-5 py-4 text-sm text-red-300">
                  {openError}
                </div>
              )}
              {topRows.map((row) => (
                <MediaRow
                  key={row.title}
                  title={row.title}
                  subtitle={row.subtitle}
                  items={row.items}
                  onOpen={(item) => void openTmdbItem(item)}
                />
              ))}
              {themeRows.length > 0 && (
                <section className="py-8 sm:py-11">
                  <p className="mb-2 text-xs font-bold uppercase tracking-[0.22em] text-[#36d6eb]">
                    Explorer par thème
                  </p>
                  <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                    Trouvez une histoire selon votre envie
                  </h2>
                  {themeRows.map((row) => (
                    <MediaRow
                      key={row.title}
                      title={row.title}
                      subtitle={row.subtitle}
                      items={row.items}
                    />
                  ))}
                </section>
              )}
              <section className="py-8 sm:py-11">
                <div className="mb-6 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
                  <div>
                    <p className="mb-2 text-xs font-bold uppercase tracking-[0.22em] text-[#36d6eb]">
                      Catalogue
                    </p>
                    <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                      Trouvez votre prochain coup de cœur
                    </h2>
                  </div>
                  <div className="flex gap-2">
                    {['Tous', 'Séries', 'Films'].map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        onClick={() => setActiveFilter(filter)}
                        className={`rounded-full px-4 py-2 text-xs font-semibold ${
                          activeFilter === filter
                            ? 'bg-[#36d6eb] text-black'
                            : 'border border-zinc-800 text-zinc-400'
                        }`}
                      >
                        {filter}
                      </button>
                    ))}
                  </div>
                </div>
                {filteredCatalog.length > 0 ? (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-5">
                    {filteredCatalog.map((item, index) => (
                      <MediaCard
                        key={item.id}
                        item={item}
                        index={index}
                        variant="grid"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-zinc-900 bg-zinc-950 px-6 py-16 text-center">
                    <p className="text-lg font-semibold text-white">Aucun résultat</p>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
          </>
        )}
      </main>

      <footer className="mt-10 border-t border-zinc-900">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-5 px-5 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10">
          <Logo />
          <p className="text-xs text-zinc-600">© 2026 FirstSeries. Une nouvelle façon de regarder.</p>
        </div>
      </footer>
      <AuthModal
        open={authOpen}
        user={user}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={setUser}
      />
    </div>
  )
}

export default App
