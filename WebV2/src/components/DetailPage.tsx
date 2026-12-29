import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Calendar, ChevronDown, Clock3, Play, Star } from 'lucide-react'
import {
  loadComments,
  loadDetail,
  loadOmdb,
  loadTmdbDetails,
  postComment,
  saveProgress,
} from '../services/api'
import type { Comment } from '../services/api'
import type {
  CatalogItem,
  Episode,
  OmdbData,
  ProgressLecture,
  TmdbDetails,
  User,
} from '../types'
import HlsPlayer from './HlsPlayer'

type Props = {
  identifier: string
  user: User | null
  onBack: () => void
}

export default function DetailPage({ identifier, user, onBack }: Props) {
  const [item, setItem] = useState<CatalogItem | null>(null)
  const [tmdb, setTmdb] = useState<TmdbDetails | null>(null)
  const [omdb, setOmdb] = useState<OmdbData | null>(null)
  const [error, setError] = useState('')
  const [selectedEpisode, setSelectedEpisode] = useState<{
    season: number
    episode: Episode
  } | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [commentText, setCommentText] = useState('')
  const [commentError, setCommentError] = useState('')
  const [openSeason, setOpenSeason] = useState<number | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setError('')
      try {
        const detail = await loadDetail(identifier)
        if (controller.signal.aborted) return
        setItem(detail)
        setOpenSeason(
          (detail.saisons || []).find((season) => season.numero)?.numero || null,
        )
        const type = detail.type?.toLowerCase() === 'film' ? 'film' : 'serie'
        if (detail.tmdbId) {
          const [tmdbData, omdbData] = await Promise.all([
            loadTmdbDetails(type, detail.tmdbId),
            loadOmdb(detail.id).catch(() => null),
          ])
          if (controller.signal.aborted) return
          setTmdb(tmdbData)
          setOmdb(omdbData)
        }
      } catch (loadError) {
        if (!controller.signal.aborted)
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Impossible de charger ce contenu',
          )
      }
    }
    void load()
    return () => controller.abort()
  }, [identifier])

  const seasons = useMemo(
    () => (item?.saisons || []).filter((season) => season.numero),
    [item],
  )

  useEffect(() => {
    const episodeId = selectedEpisode?.episode.id
    if (!episodeId) {
      setComments([])
      return
    }
    let cancelled = false
    void loadComments(episodeId)
      .then((data) => {
        if (!cancelled) setComments(data)
      })
      .catch(() => {
        if (!cancelled) setComments([])
      })
    return () => {
      cancelled = true
    }
  }, [selectedEpisode])

  const saveLecture = (lecture: ProgressLecture) => {
    localStorage.setItem(`firstseries-progress:${lecture.serieId}`, JSON.stringify(lecture))
    if (!user) return
    const profileId =
      localStorage.getItem('firstseries-profile') || 'default'
    void saveProgress(profileId, lecture).catch(() => undefined)
  }

  const submitComment = async (event: FormEvent) => {
    event.preventDefault()
    const episodeId = selectedEpisode?.episode.id
    if (!episodeId || !commentText.trim()) return
    setCommentError('')
    try {
      const pseudo = user?.email?.split('@')[0] || 'Anonyme'
      const comment = await postComment(episodeId, pseudo, commentText.trim())
      setComments((items) => [comment, ...items])
      setCommentText('')
    } catch (error) {
      setCommentError(
        error instanceof Error ? error.message : 'Impossible d’ajouter le commentaire',
      )
    }
  }

  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-5 py-32 text-center">
        <p className="text-lg font-semibold text-red-300">{error}</p>
        <button type="button" onClick={onBack} className="mt-5 text-sm text-[#36d6eb]">
          Retour au catalogue
        </button>
      </main>
    )
  }

  if (!item) {
    return (
      <main className="grid min-h-screen place-items-center text-sm text-zinc-500">
        Chargement du contenu…
      </main>
    )
  }

  const isMovie = item.type?.toLowerCase() === 'film'
  const background = item.backdrop || tmdb?.backdrop
  const title = item.titre || tmdb?.title || 'Contenu'
  const date = item.date || tmdb?.releaseDate || ''
  const year = date.slice(0, 4)
  const genres = item.genres || tmdb?.genres || []
  const firstHlsUrl = (sources?: { url?: string; type?: string }[]) =>
    sources?.find(
      (source) =>
        source?.type === 'hls' ||
        (typeof source?.url === 'string' && /\.m3u8(?:[?#]|$)/i.test(source.url)),
    )?.url

  return (
    <main className="min-h-screen bg-black">
      <section className="relative min-h-[560px] overflow-hidden bg-zinc-950">
        {!background && (
          <div
            className="absolute inset-0 animate-pulse bg-gradient-to-r from-zinc-900 via-zinc-950 to-zinc-900"
            aria-hidden="true"
          />
        )}
        {background && (
          <img
            src={background}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-black via-black/85 to-black/25" />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-black/20" />
        <button
          type="button"
          onClick={onBack}
          className="absolute left-5 top-6 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-black/35 px-3 py-2 text-sm text-zinc-200 backdrop-blur-sm hover:bg-black/60 hover:text-white sm:left-8 sm:top-8 lg:left-12"
        >
          <ArrowLeft size={18} /> Retour
        </button>
        <div className="relative mx-auto flex min-h-[560px] max-w-[1600px] items-end px-5 pb-16 pt-32 sm:px-8 lg:px-12">
          <div className="max-w-3xl">
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-[#36d6eb]">
              {isMovie ? 'Film' : 'Série'} · {tmdb?.certification || 'Tous publics'}
            </p>
            <h1 className="text-5xl font-black leading-none tracking-tight text-white sm:text-7xl">
              {title}
            </h1>
            <div className="mt-5 flex flex-wrap gap-4 text-sm text-zinc-300">
              {year && (
                <span className="flex items-center gap-1.5">
                  <Calendar size={15} /> {year}
                </span>
              )}
              {tmdb?.runtime && (
                <span className="flex items-center gap-1.5">
                  <Clock3 size={15} /> {tmdb.runtime} min
                </span>
              )}
              {tmdb?.rating ? (
                <span className="flex items-center gap-1.5 text-[#7be7f3]">
                  <Star size={15} fill="currentColor" /> {tmdb.rating.toFixed(1)}
                </span>
              ) : null}
            </div>
            <p className="mt-6 max-w-2xl text-sm leading-6 text-zinc-300 sm:text-base">
              {tmdb?.overview || item.synopsis || 'Découvrez ce contenu sur FirstSeries.'}
            </p>
            <div className="mt-7 flex flex-wrap gap-2">
              {genres.map((genre) => (
                <span
                  key={genre}
                  className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300"
                >
                  {genre}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setSelectedEpisode(
                  isMovie
                    ? null
                    : {
                        season: seasons[0]?.numero || 1,
                        episode: seasons[0]?.episodes?.[0] || {},
                      },
                )
              }
              className="mt-8 inline-flex h-12 items-center gap-2 rounded-md bg-[#36d6eb] px-6 font-bold text-black"
            >
              <Play size={18} fill="currentColor" /> Lancer la lecture
            </button>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1600px] px-5 py-12 sm:px-8 lg:px-12">
        {!isMovie && selectedEpisode && (
          <section className="mb-12">
            <h2 className="mb-5 text-2xl font-bold text-white">
              Lecture · Saison {selectedEpisode.season}, épisode{' '}
              {selectedEpisode.episode.numero || 1}
            </h2>
            <HlsPlayer
              key={`${item.id}-${selectedEpisode.season}-${selectedEpisode.episode.numero || 1}`}
              title={title}
              serieId={item.id}
              tmdbId={item.tmdbId}
              season={selectedEpisode.season}
              episode={selectedEpisode.episode.numero}
              directUrl={
                firstHlsUrl(selectedEpisode.episode.sources) ||
                selectedEpisode.episode.videoUrl
              }
              onProgress={saveLecture}
            />
          </section>
        )}

        {isMovie && selectedEpisode === null && (
          <section className="mb-12">
            <h2 className="mb-5 text-2xl font-bold text-white">Lecture</h2>
            <HlsPlayer
              key={item.id}
              title={title}
              serieId={item.id}
              tmdbId={item.tmdbId}
              directUrl={firstHlsUrl(item.sources) || item.videoUrl}
              onProgress={saveLecture}
            />
          </section>
        )}

        {omdb?.imdbData && (
          <section className="mb-12 rounded-xl border border-zinc-900 bg-zinc-950 p-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#36d6eb]">
                  Informations OMDb
                </p>
                <h2 className="mt-2 text-xl font-bold text-white">
                  {omdb.imdbData.Title}
                </h2>
              </div>
              {omdb.imdbData.imdbRating && (
                <span className="text-2xl font-black text-[#36d6eb]">
                  {omdb.imdbData.imdbRating}/10
                </span>
              )}
            </div>
            {omdb.imdbData.Plot && (
              <p className="mt-4 text-sm leading-6 text-zinc-400">
                {omdb.imdbData.Plot}
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-xs text-zinc-500">
              {omdb.imdbData.Rated && <span>Classification : {omdb.imdbData.Rated}</span>}
              {omdb.imdbData.Runtime && <span>Durée : {omdb.imdbData.Runtime}</span>}
              {omdb.imdbData.Awards && <span>{omdb.imdbData.Awards}</span>}
            </div>
          </section>
        )}

        {!isMovie && seasons.length > 0 && (
          <section className="mb-12">
            <h2 className="mb-5 text-2xl font-bold text-white">Épisodes</h2>
            <div className="space-y-3">
              {seasons.map((season) => {
                const seasonNumber = season.numero || 0
                const isOpen = openSeason === seasonNumber
                return (
                  <div
                    key={season.id || season.numero}
                    className="overflow-hidden rounded-lg border border-zinc-900 bg-zinc-950"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setOpenSeason((current) =>
                          current === seasonNumber ? null : seasonNumber,
                        )
                      }
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between px-4 py-4 text-left"
                    >
                      <span>
                        <strong className="text-lg text-zinc-200">
                          Saison {season.numero}
                        </strong>
                        <small className="ml-3 text-xs text-zinc-500">
                          {(season.episodes || []).length} épisode
                          {(season.episodes || []).length > 1 ? 's' : ''}
                        </small>
                      </span>
                      <ChevronDown
                        size={20}
                        className={`text-[#36d6eb] transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="grid gap-3 border-t border-zinc-900 p-4 sm:grid-cols-2">
                        {(season.episodes || []).map((episode) => (
                          <button
                            type="button"
                            key={episode.id || episode.numero}
                            onClick={() =>
                              setSelectedEpisode({
                                season: seasonNumber,
                                episode,
                              })
                            }
                            className="flex items-center gap-4 rounded-lg border border-zinc-900 bg-black p-3 text-left transition hover:border-[#36d6eb]/50"
                          >
                            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-zinc-900 text-sm font-bold text-[#36d6eb]">
                              {episode.numero}
                            </span>
                            <span className="min-w-0">
                              <strong className="block truncate text-sm text-white">
                                {episode.titre || `Épisode ${episode.numero}`}
                              </strong>
                              <small className="line-clamp-2 mt-1 block text-xs text-zinc-500">
                                {episode.synopsis}
                              </small>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {selectedEpisode?.episode.id && (
          <section className="mb-12">
            <h2 className="mb-5 text-2xl font-bold text-white">Commentaires</h2>
            <form onSubmit={submitComment} className="mb-6 flex gap-3">
              <input
                value={commentText}
                onChange={(event) => setCommentText(event.target.value)}
                maxLength={1000}
                placeholder="Partager votre avis…"
                className="h-12 min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-4 text-sm text-white"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#36d6eb] px-5 text-sm font-bold text-black"
              >
                Publier
              </button>
            </form>
            {commentError && <p className="mb-4 text-sm text-red-400">{commentError}</p>}
            <div className="space-y-3">
              {comments.map((comment) => (
                <article key={comment.id} className="rounded-lg border border-zinc-900 bg-zinc-950 p-4">
                  <div className="flex justify-between gap-4">
                    <strong className="text-sm text-white">{comment.pseudo}</strong>
                    <time className="text-xs text-zinc-600">
                      {new Date(comment.date).toLocaleDateString('fr-FR')}
                    </time>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-zinc-400">{comment.texte}</p>
                </article>
              ))}
            </div>
          </section>
        )}

        {tmdb?.cast && tmdb.cast.length > 0 && (
          <section>
            <h2 className="mb-5 text-2xl font-bold text-white">Distribution</h2>
            <div className="no-scrollbar flex gap-4 overflow-x-auto">
              {tmdb.cast.map((person) => (
                <div key={person.id} className="w-36 shrink-0">
                  {person.photo ? (
                    <img
                      src={person.photo}
                      alt=""
                      className="aspect-[3/4] w-full rounded-lg object-cover"
                    />
                  ) : (
                    <div className="aspect-[3/4] rounded-lg bg-zinc-900" />
                  )}
                  <p className="mt-2 text-sm font-semibold text-white">{person.name}</p>
                  <p className="text-xs text-zinc-500">{person.character}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
