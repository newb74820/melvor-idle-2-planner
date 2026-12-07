import { liveQuery } from 'dexie';
import { FileUp, Save, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CharacterProfile, DecodedSave } from '../schemas/save';
import { deleteCharacterProfile, listCharacterProfiles, saveCharacterProfile } from '../storage/profiles';

type Props = {
  activeSave: DecodedSave | null;
  usingSavedProfile: boolean;
  autoRefreshEnabled: boolean;
  onLoad: (save: DecodedSave) => void;
  onImport: () => void;
};

const number = new Intl.NumberFormat();
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function CharacterProfilesView({ activeSave, usingSavedProfile, autoRefreshEnabled, onLoad, onImport }: Props) {
  const [profiles, setProfiles] = useState<CharacterProfile[] | null>(null);
  const [listError, setListError] = useState(false);
  const [pendingDeletion, setPendingDeletion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    const subscription = liveQuery(() => listCharacterProfiles()).subscribe({
      next: setProfiles,
      error: () => setListError(true),
    });
    return () => subscription.unsubscribe();
  }, []);

  async function changeProfile(action: () => Promise<unknown>, success: string, failure: string) {
    setBusy(true);
    setFeedback(null);
    try {
      await action();
      setPendingDeletion(null);
      setFeedback({ text: success });
    } catch {
      setFeedback({ text: failure, error: true });
    } finally {
      setBusy(false);
    }
  }

  const activeName = activeSave?.name || 'Unnamed character';
  const savedActiveCharacter = profiles?.find(({ id }) => id === activeSave?.uuid);

  return <div className="content-wrap settings-view">
    <section className="page-heading dashboard-heading">
      <div className="heading-icon"><UserRound size={21} /></div>
      <div><h1>Character profiles</h1><p className="heading-subtitle">Save and switch between characters on this device.</p></div>
      <button className="secondary-button dashboard-import profile-action" type="button" onClick={onImport} disabled={busy}>
        <FileUp size={14} aria-hidden="true" /> Import character
      </button>
    </section>
    <section className="settings-section profile-section" aria-labelledby="active-character-title">
      <div className="settings-section-heading"><h2 id="active-character-title">Active character</h2></div>
      {activeSave ? <>
        <div className="profile-row">
          <div><strong>{activeName}</strong><p>{activeSave.mode} · Total level {number.format(activeSave.totalLevel)}</p></div>
          <button className="secondary-button profile-action" type="button" disabled={busy || profiles === null}
            onClick={() => void changeProfile(() => saveCharacterProfile(activeSave), `${activeName} saved.`, 'Could not save the character profile.')}>
            <Save size={14} aria-hidden="true" /> {savedActiveCharacter ? 'Update profile' : 'Save profile'}
          </button>
        </div>
        {usingSavedProfile && autoRefreshEnabled && <p className="planner-note">Auto-refresh is paused while you use a saved profile. Import a save or refresh the selected save file to resume.</p>}
      </> : <p className="profile-empty planner-note">Import a save or load a profile to use its skill levels and bank in the planner.</p>}
    </section>
    <section className="settings-section profile-section" aria-labelledby="saved-characters-title">
      <div className="settings-section-heading"><h2 id="saved-characters-title">Saved profiles</h2></div>
      {listError ? <p className="profile-empty planner-warning" role="alert">Could not read profiles stored on this device.</p>
        : profiles === null ? <p className="profile-empty planner-note" role="status">Loading profiles…</p>
        : profiles.length === 0 ? <p className="profile-empty planner-note">No saved profiles yet.</p>
        : <ul className="profile-list">
          {profiles.map((profile) => <li className="profile-row" key={profile.id}>
            <div>
              <strong>{profile.name}</strong>
              <p>{profile.mode} · Total level {number.format(profile.data.totalLevel)}</p>
              <p>Profile saved <time dateTime={profile.importedAt}>{date.format(new Date(profile.importedAt))}</time></p>
            </div>
            <div className="profile-actions">
              {pendingDeletion === profile.id ? <>
                <button className="secondary-button" type="button" disabled={busy} onClick={() => setPendingDeletion(null)}>Cancel</button>
                <button className="secondary-button" type="button" disabled={busy} aria-label={`Confirm deletion of ${profile.name}`}
                  onClick={() => void changeProfile(() => deleteCharacterProfile(profile.id), `${profile.name} deleted.`, 'Could not delete the character profile.')}>
                  Confirm delete
                </button>
              </> : <>
                <button className="secondary-button" type="button" disabled={busy} aria-label={`Load ${profile.name}`}
                  onClick={() => { onLoad(profile.data); setFeedback({ text: `${profile.name} is now active.` }); }}>Load</button>
                <button className="secondary-button" type="button" disabled={busy} aria-label={`Delete ${profile.name}`}
                  onClick={() => setPendingDeletion(profile.id)}>Delete</button>
              </>}
            </div>
          </li>)}
        </ul>}
    </section>
    {feedback && <p className={feedback.error ? 'profile-feedback planner-warning' : 'profile-feedback planner-note'}
      role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
  </div>;
}
