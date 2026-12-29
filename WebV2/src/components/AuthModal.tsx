import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { LogOut, ShieldCheck, Trash2, UserRound, X } from 'lucide-react'
import {
  authLogin,
  authLogout,
  authRegister,
  changePassword,
  createProfile,
  deleteAccount,
  deleteProfile,
  loadProfiles,
  loadSettings,
  saveSettings,
} from '../services/api'
import type { Profile, User } from '../types'

type Props = {
  open: boolean
  user: User | null
  onClose: () => void
  onAuthenticated: (user: User | null) => void
}

export default function AuthModal({
  open,
  user,
  onClose,
  onAuthenticated,
}: Props) {
  const [register, setRegister] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [selectedProfile, setSelectedProfile] = useState('')
  const [profileName, setProfileName] = useState('')
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')

  useEffect(() => {
    if (!open || !user) return
    let cancelled = false
    async function loadAccount() {
      try {
        const [profileData, settings] = await Promise.all([
          loadProfiles(),
          loadSettings(),
        ])
        if (cancelled) return
        setProfiles(profileData)
        const selected =
          settings.selected_profile_id == null
            ? 'default'
            : String(settings.selected_profile_id)
        setSelectedProfile(selected)
        localStorage.setItem('firstseries-profile', selected)
      } catch (accountError) {
        if (!cancelled)
          setError(
            accountError instanceof Error
              ? accountError.message
              : 'Impossible de charger le compte',
          )
      }
    }
    void loadAccount()
    return () => {
      cancelled = true
    }
  }, [open, user])

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = register
        ? await authRegister(email, password)
        : await authLogin(email, password)
      onAuthenticated(result.user)
      setPassword('')
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Connexion impossible')
    } finally {
      setBusy(false)
    }
  }

  const selectProfile = async (profileId: string) => {
    setBusy(true)
    setError('')
    try {
      const numericId = profileId === 'default' ? null : Number(profileId)
      await saveSettings({
        selectedProfileId: numericId,
        notifications: true,
        privacyMode: 'standard',
      })
      setSelectedProfile(profileId)
      localStorage.setItem('firstseries-profile', profileId)
    } catch (settingsError) {
      setError(
        settingsError instanceof Error
          ? settingsError.message
          : 'Impossible de sélectionner le profil',
      )
    } finally {
      setBusy(false)
    }
  }

  const addProfile = async (event: FormEvent) => {
    event.preventDefault()
    if (!profileName.trim()) return
    setBusy(true)
    setError('')
    try {
      const profile = await createProfile(profileName.trim(), '👤')
      setProfiles((items) => [...items, profile])
      setProfileName('')
      await selectProfile(String(profile.id))
    } catch (profileError) {
      setError(
        profileError instanceof Error
          ? profileError.message
          : 'Impossible de créer le profil',
      )
    } finally {
      setBusy(false)
    }
  }

  const removeProfile = async (profile: Profile) => {
    if (!profile.id || !window.confirm(`Supprimer le profil « ${profile.name} » ?`)) return
    setBusy(true)
    try {
      await deleteProfile(profile.id)
      setProfiles((items) => items.filter((item) => item.id !== profile.id))
      if (selectedProfile === String(profile.id)) await selectProfile('default')
    } finally {
      setBusy(false)
    }
  }

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await changePassword(oldPassword, newPassword)
      setOldPassword('')
      setNewPassword('')
    } catch (passwordError) {
      setError(
        passwordError instanceof Error
          ? passwordError.message
          : 'Impossible de changer le mot de passe',
      )
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    setBusy(true)
    try {
      await authLogout()
      onAuthenticated(null)
      localStorage.removeItem('firstseries-profile')
    } finally {
      setBusy(false)
    }
  }

  const removeAccount = async () => {
    if (!window.confirm('Supprimer définitivement votre compte et toute votre progression ?'))
      return
    setBusy(true)
    try {
      await deleteAccount()
      onAuthenticated(null)
      localStorage.removeItem('firstseries-profile')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[70] grid place-items-center bg-black/85 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose()
          }}
        >
          <motion.section
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20 }}
            role="dialog"
            aria-modal="true"
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl"
          >
            <div className="mb-6 flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#36d6eb]">
                  Compte FirstSeries
                </p>
                <h2 className="mt-2 text-2xl font-bold text-white">
                  {user ? 'Votre espace' : register ? 'Créer un compte' : 'Connexion'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="grid h-9 w-9 place-items-center rounded-full text-zinc-400 hover:bg-zinc-900 hover:text-white"
                aria-label="Fermer"
              >
                <X size={20} />
              </button>
            </div>

            {!user ? (
              <form onSubmit={submitAuth} className="space-y-4">
                <label className="block text-sm text-zinc-400">
                  Email
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="mt-2 h-12 w-full rounded-lg border border-zinc-800 bg-black px-4 text-white outline-none focus:border-[#36d6eb]"
                  />
                </label>
                <label className="block text-sm text-zinc-400">
                  Mot de passe
                  <input
                    required
                    minLength={10}
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="mt-2 h-12 w-full rounded-lg border border-zinc-800 bg-black px-4 text-white outline-none focus:border-[#36d6eb]"
                  />
                </label>
                {error && <p className="text-sm text-red-400">{error}</p>}
                <button
                  disabled={busy}
                  type="submit"
                  className="h-12 w-full rounded-lg bg-[#36d6eb] font-bold text-black disabled:opacity-50"
                >
                  {register ? 'Créer mon compte' : 'Se connecter'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRegister((value) => !value)
                    setError('')
                  }}
                  className="w-full text-sm text-zinc-400 hover:text-white"
                >
                  {register ? 'Déjà un compte ? Se connecter' : 'Créer un compte'}
                </button>
              </form>
            ) : (
              <div className="space-y-8">
                <div className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-black p-4">
                  <UserRound className="text-[#36d6eb]" />
                  <div>
                    <p className="font-semibold text-white">{user.email}</p>
                    <p className="text-xs text-zinc-500">Compte synchronisé</p>
                  </div>
                </div>

                <section>
                  <h3 className="mb-3 font-semibold text-white">Profils</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => void selectProfile('default')}
                      className={`rounded-lg border p-3 text-left ${
                        selectedProfile === 'default'
                          ? 'border-[#36d6eb] bg-[#36d6eb]/10'
                          : 'border-zinc-800'
                      }`}
                    >
                      Profil principal
                    </button>
                    {profiles.map((profile) => (
                      <div key={profile.id} className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void selectProfile(String(profile.id))}
                          className={`flex-1 rounded-lg border p-3 text-left ${
                            selectedProfile === String(profile.id)
                              ? 'border-[#36d6eb] bg-[#36d6eb]/10'
                              : 'border-zinc-800'
                          }`}
                        >
                          {profile.avatar} {profile.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeProfile(profile)}
                          className="px-2 text-zinc-500 hover:text-red-400"
                          aria-label={`Supprimer ${profile.name}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={addProfile} className="mt-3 flex gap-2">
                    <input
                      value={profileName}
                      onChange={(event) => setProfileName(event.target.value)}
                      placeholder="Nom du nouveau profil"
                      className="h-11 min-w-0 flex-1 rounded-lg border border-zinc-800 bg-black px-3 text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg border border-zinc-700 px-4 text-sm text-white"
                    >
                      Ajouter
                    </button>
                  </form>
                </section>

                <section>
                  <h3 className="mb-3 font-semibold text-white">Mot de passe</h3>
                  <form onSubmit={submitPassword} className="grid gap-3 sm:grid-cols-2">
                    <input
                      required
                      minLength={10}
                      type="password"
                      value={oldPassword}
                      onChange={(event) => setOldPassword(event.target.value)}
                      placeholder="Ancien mot de passe"
                      className="h-11 rounded-lg border border-zinc-800 bg-black px-3 text-sm text-white"
                    />
                    <input
                      required
                      minLength={10}
                      type="password"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      placeholder="Nouveau mot de passe"
                      className="h-11 rounded-lg border border-zinc-800 bg-black px-3 text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="sm:col-span-2 rounded-lg border border-zinc-700 py-3 text-sm text-white"
                    >
                      Modifier le mot de passe
                    </button>
                  </form>
                </section>

                {error && <p className="text-sm text-red-400">{error}</p>}
                <div className="flex flex-wrap gap-3 border-t border-zinc-900 pt-5">
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="flex items-center gap-2 rounded-lg border border-zinc-700 px-4 py-2 text-sm text-white"
                  >
                    <LogOut size={16} /> Se déconnecter
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeAccount()}
                    className="flex items-center gap-2 rounded-lg border border-red-900 px-4 py-2 text-sm text-red-400"
                  >
                    <Trash2 size={16} /> Supprimer le compte
                  </button>
                  <span className="ml-auto flex items-center gap-2 text-xs text-zinc-500">
                    <ShieldCheck size={15} /> Session sécurisée
                  </span>
                </div>
              </div>
            )}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
