import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { supabase, fnUrl, SUPABASE_ANON_KEY } from '../lib/supabase.js';
import LangToggle from '../components/LangToggle.jsx';

// Call an admin Edge Function with the current session token
async function callAdminFn(name, body) {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch(fnUrl(name), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${session?.access_token}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

const ROLES = ['viewer', 'editor', 'admin'];

const ROLE_INFO = {
  admin:  { color: '#8f6f34', bg: 'rgba(143,111,52,0.13)' },
  editor: { color: '#b07d2a', bg: 'rgba(176,125,42,0.13)' },
  viewer: { color: '#9a9080', bg: 'rgba(154,144,128,0.14)' },
};

const BLANK_USER = { email: '', name: '', password: '', role: 'viewer' };

export default function Admin({ theme, onToggleTheme }) {
  const { user } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUser, setNewUser] = useState(BLANK_USER);
  const [addError, setAddError] = useState('');
  const [addLoading, setAddLoading] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [editError, setEditError] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [showEditPass, setShowEditPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);

  useEffect(() => {
    if (user?.role !== 'admin') { navigate('/'); return; }
    fetchUsers();
    fetchSettings();
  }, [user]);

  async function fetchUsers() {
    const { data } = await supabase
      .from('profiles').select('id,email,name,role,created_at').order('created_at');
    if (data) setUsers(data);
    setLoading(false);
  }

  async function fetchSettings() {
    const { data } = await supabase.from('settings').select('value').eq('key', 'open_registration').single();
    setRegistrationOpen(data?.value === 'true');
  }

  async function toggleRegistration() {
    setSettingsLoading(true);
    const next = !registrationOpen;
    const { error: e } = await supabase.from('settings')
      .update({ value: next ? 'true' : 'false' }).eq('key', 'open_registration');
    if (!e) setRegistrationOpen(next);
    setSettingsLoading(false);
  }

  function startEdit(u) {
    setEditingId(u.id);
    setEditForm({ name: u.name, role: u.role, password: '' });
    setEditError('');
    setShowEditPass(false);
  }

  async function saveEdit(e) {
    e.preventDefault();
    setEditError('');
    setEditLoading(true);
    const body = { action: 'update', id: editingId, name: editForm.name, role: editForm.role };
    if (editForm.password) body.password = editForm.password;
    const { ok, data } = await callAdminFn('admin-manage-user', body);
    if (!ok) { setEditError(data.error); setEditLoading(false); return; }
    setUsers(u => u.map(x => x.id === editingId ? data.user : x));
    setEditingId(null);
    setEditLoading(false);
  }

  async function deleteUser(id) {
    if (!confirm(t('admin.confirmRemove'))) return;
    setError('');
    const { ok, data } = await callAdminFn('admin-manage-user', { action: 'delete', id });
    if (!ok) { setError(data.error); return; }
    setUsers(u => u.filter(x => x.id !== id));
  }

  async function addUser(e) {
    e.preventDefault();
    setAddError('');
    setAddLoading(true);
    const { ok, data } = await callAdminFn('admin-create-user', newUser);
    if (!ok) { setAddError(data.error); setAddLoading(false); return; }
    setUsers(u => [...u, data.user]);
    setNewUser(BLANK_USER);
    setShowAddUser(false);
    setAddLoading(false);
  }

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div className="back-nav" style={{ marginBottom: 0 }} onClick={() => navigate('/')}>{t('common.back')}</div>
        <div className="mobile-only" style={{ display: 'flex', gap: 8 }}>
          <button className="theme-toggle" onClick={onToggleTheme}>{theme === 'dark' ? '☀️' : '🌙'}</button>
          <LangToggle />
        </div>
      </div>

      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.4px' }}>{t('admin.title')}</h1>
        <p style={{ fontSize: 13, color: 'var(--text-3)', marginTop: 4 }}>
          {t('admin.subtitle')}
        </p>
      </div>

      {/* Registration toggle */}
      <div className="section" style={{ marginBottom: 16 }}>
        <div className="section-label">{t('admin.registration')}</div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0' }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--text)' }}>{t('admin.openRegistration')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
              {registrationOpen ? t('admin.regOpenDesc') : t('admin.regClosedDesc')}
            </div>
          </div>
          <button
            className={`btn btn-sm ${registrationOpen ? 'btn-danger' : 'btn-primary'}`}
            onClick={toggleRegistration}
            disabled={settingsLoading}
            style={{ minWidth: 72 }}
          >
            {settingsLoading ? '…' : registrationOpen ? t('admin.close') : t('admin.open')}
          </button>
        </div>
      </div>

      {/* Role legend */}
      <div className="section" style={{ marginBottom: 16 }}>
        <div className="section-label">{t('admin.roles')}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {Object.entries(ROLE_INFO).map(([key, info]) => (
            <div key={key} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <span className="role-badge" style={{ background: info.bg, color: info.color, marginTop: 1 }}>
                {t(`role.${key}`)}
              </span>
              <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
                {key === 'admin' && t('admin.roleAdminDesc')}
                {key === 'editor' && t('admin.roleEditorDesc')}
                {key === 'viewer' && t('admin.roleViewerDesc')}
              </span>
            </div>
          ))}
        </div>
      </div>

      {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}

      {/* User list */}
      <div className="section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <div className="section-label" style={{ marginBottom: 0 }}>{t('admin.nUsers', { n: users.length, s: users.length === 1 ? '' : 's' })}</div>
          <button className="btn btn-primary btn-sm" onClick={() => { setShowAddUser(v => !v); setAddError(''); setEditingId(null); }}>
            {showAddUser ? t('common.cancel') : t('admin.addUser')}
          </button>
        </div>

        {/* Add user form */}
        {showAddUser && (
          <form onSubmit={addUser} style={{ padding: '14px 0 10px', borderBottom: '1px solid var(--border)' }}>
            {addError && <div className="auth-error" style={{ marginBottom: 10 }}>{addError}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                  <label>{t('admin.fullName')}</label>
                  <input className="input input-full" placeholder="Jane Smith" value={newUser.name}
                    onChange={e => setNewUser(u => ({ ...u, name: e.target.value }))} required />
                </div>
                <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                  <label>{t('admin.email')}</label>
                  <input className="input input-full" type="email" placeholder="jane@example.com" value={newUser.email}
                    onChange={e => setNewUser(u => ({ ...u, email: e.target.value }))} required />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                  <label>{t('admin.password')}</label>
                  <div style={{ position: 'relative' }}>
                    <input className="input input-full" type={showNewPass ? 'text' : 'password'}
                      placeholder={t('login.passwordPlaceholder')} value={newUser.password}
                      onChange={e => setNewUser(u => ({ ...u, password: e.target.value }))}
                      style={{ paddingRight: 36 }} required />
                    <button type="button" onClick={() => setShowNewPass(v => !v)}
                      style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: 'var(--text-3)', padding: 0 }}>
                      {showNewPass ? '🙈' : '👁'}
                    </button>
                  </div>
                </div>
                <div className="field" style={{ minWidth: 110, marginBottom: 0 }}>
                  <label>{t('admin.role')}</label>
                  <select className="input input-full role-select" value={newUser.role}
                    onChange={e => setNewUser(u => ({ ...u, role: e.target.value }))}>
                    {ROLES.map(r => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
                  </select>
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={addLoading} style={{ alignSelf: 'flex-end' }}>
                {addLoading ? t('admin.creating') : t('admin.createUser')}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-3)' }}>{t('common.loading')}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {users.map((u, i) => {
              const isSelf = u.id === user.id;
              const isEditing = editingId === u.id;
              return (
                <div key={u.id} style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                  {isEditing ? (
                    /* Inline edit form */
                    <form onSubmit={saveEdit} style={{ padding: '14px 0' }}>
                      {editError && <div className="auth-error" style={{ marginBottom: 10 }}>{editError}</div>}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                            <label>{t('admin.fullName')}</label>
                            <input className="input input-full" value={editForm.name}
                              onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} required />
                          </div>
                          <div className="field" style={{ minWidth: 110, marginBottom: 0 }}>
                            <label>{t('admin.role')}</label>
                            <select className="input input-full role-select" value={editForm.role}
                              onChange={e => setEditForm(f => ({ ...f, role: e.target.value }))}
                              disabled={isSelf}>
                              {ROLES.map(r => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
                            </select>
                          </div>
                        </div>
                        <div className="field" style={{ marginBottom: 0 }}>
                          <label>{t('admin.newPassword')} <span style={{ color: 'var(--text-3)', fontWeight: 400 }}>{t('admin.keepBlank')}</span></label>
                          <div style={{ position: 'relative' }}>
                            <input className="input input-full" type={showEditPass ? 'text' : 'password'}
                              placeholder={t('admin.newPasswordPlaceholder')} value={editForm.password}
                              onChange={e => setEditForm(f => ({ ...f, password: e.target.value }))}
                              style={{ paddingRight: 36 }} />
                            <button type="button" onClick={() => setShowEditPass(v => !v)}
                              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: 'var(--text-3)', padding: 0 }}>
                              {showEditPass ? '🙈' : '👁'}
                            </button>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingId(null)}>{t('common.cancel')}</button>
                          <button type="submit" className="btn btn-primary btn-sm" disabled={editLoading}>
                            {editLoading ? t('common.saving') : t('common.save')}
                          </button>
                        </div>
                      </div>
                    </form>
                  ) : (
                    /* User row */
                    <div className="user-row">
                      <div className="user-avatar">
                        {u.name?.[0]?.toUpperCase() || '?'}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
                          {u.name}
                          {isSelf && <span style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 500 }}>{t('admin.you')}</span>}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 1 }}>{u.email}</div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        <span className="role-badge" style={{ background: ROLE_INFO[u.role]?.bg, color: ROLE_INFO[u.role]?.color }}>
                          {t(`role.${u.role}`)}
                        </span>
                        <button className="edit-item-btn" onClick={() => { startEdit(u); setShowAddUser(false); }} title="Edit user">✎</button>
                        {!isSelf && (
                          <button className="delete-btn" onClick={() => deleteUser(u.id)} title="Remove user">✕</button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
