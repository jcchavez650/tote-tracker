import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import ToteIcon from '../components/ToteIcon.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { supabase, fnUrl, SUPABASE_ANON_KEY, shareLink } from '../lib/supabase.js';
import LangToggle from '../components/LangToggle.jsx';
import { parseItemList } from '../lib/parseItems.js';

const ALL_TAGS = ['Garage', 'Kitchen', 'Bedroom', 'Office', 'Holiday', 'Tools', 'Clothes', 'Sports', 'Electronics', 'Other'];

export default function ToteDetail({ theme, onToggleTheme }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useLang();

  const canEdit = user?.role === 'editor' || user?.role === 'admin';

  const [tote, setTote] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState(null);
  const [photoUrls, setPhotoUrls] = useState({});
  const [uploading, setUploading] = useState(false);
  const [pendingScan, setPendingScan] = useState(null);
  const [savingScan, setSavingScan] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [promptCopied, setPromptCopied] = useState(false);
  const [newItem, setNewItem] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [tab, setTab] = useState('items');
  const [editingTote, setEditingTote] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [editingItem, setEditingItem] = useState(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef();
  const cameraRef = useRef();

  useEffect(() => { fetchTote(); }, [id]);

  // Generate the QR image whenever the share token changes
  useEffect(() => {
    if (tote?.share_token) {
      QRCode.toDataURL(shareLink(tote.share_token), { width: 300, margin: 1 }).then(setQrDataUrl).catch(() => setQrDataUrl(null));
    } else {
      setQrDataUrl(null);
    }
  }, [tote?.share_token]);

  async function fetchTote() {
    const { data } = await supabase
      .from('totes').select('*, items(*), photos(*)').eq('id', id).single();
    if (!data) return;
    data.items = (data.items || []).sort((a, b) => a.name.localeCompare(b.name));
    data.photos = (data.photos || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    setTote(data);
    setEditForm({ label: data.label, location: data.location || '', tags: data.tags || [] });
    // Signed URLs for private photos
    const urls = {};
    for (const p of data.photos) {
      const { data: signed } = await supabase.storage.from('tote-photos').createSignedUrl(p.path, 3600);
      if (signed?.signedUrl) urls[p.id] = signed.signedUrl;
    }
    setPhotoUrls(urls);
  }

  // Shrink big phone photos before upload — the AI vision API caps images at ~5 MB.
  async function downscaleImage(file, maxDim = 1568, quality = 0.85) {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      if (scale === 1 && file.size < 3 * 1024 * 1024) return file;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', quality));
      return blob || file;
    } catch {
      return file;
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function analyzePhoto(file) {
    setUploading(true);
    try {
      const optimized = await downscaleImage(file);
      const image_base64 = await blobToBase64(optimized);
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(fnUrl('analyze'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({ image_base64, media_type: 'image/jpeg' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const items = (data.items || []).map((it, idx) => ({ ...it, _id: `scan-${Date.now()}-${idx}` }));
        setPendingScan({ items, blob: optimized });
      } else {
        alert(t('detail.analysisFailed') + (data.error || t('detail.unknown')));
      }
    } catch (e) { alert(t('detail.uploadFailed') + e.message); }
    setUploading(false);
  }

  function removePendingItem(localId) {
    setPendingScan(p => ({ ...p, items: p.items.filter(i => i._id !== localId) }));
  }
  function updatePendingItem(localId, patch) {
    setPendingScan(p => ({ ...p, items: p.items.map(i => i._id === localId ? { ...i, ...patch } : i) }));
  }
  function cancelScan() { setPendingScan(null); }

  // Paste-a-list import (e.g. a list the Claude app produced from a photo)
  function reviewPastedList() {
    const items = parseItemList(pasteText);
    if (!items.length) { alert(t('detail.pasteEmpty')); return; }
    setPendingScan({
      items: items.map((it, idx) => ({ ...it, _id: `paste-${Date.now()}-${idx}` })),
      blob: null,
    });
    setPasteOpen(false);
    setPasteText('');
  }

  function copyClaudePrompt() {
    navigator.clipboard.writeText(t('detail.claudePrompt'));
    setPromptCopied(true);
    setTimeout(() => setPromptCopied(false), 2000);
  }

  async function confirmScan() {
    setSavingScan(true);
    try {
      // Upload the scan photo to Storage and record it
      if (pendingScan.blob) {
        const path = `${id}/${Date.now()}.jpg`;
        const { error: upErr } = await supabase.storage.from('tote-photos')
          .upload(path, pendingScan.blob, { contentType: 'image/jpeg' });
        if (!upErr) await supabase.from('photos').insert({ tote_id: id, path });
      }

      // Merge detected items into the tote (sum quantity for matching names)
      const existing = tote.items || [];
      const toInsert = [];
      for (const it of pendingScan.items) {
        const name = it.name.trim();
        if (!name) continue;
        const match = existing.find(e => e.name.toLowerCase().trim() === name.toLowerCase());
        if (match) {
          await supabase.from('items').update({ quantity: match.quantity + (it.quantity || 1) }).eq('id', match.id);
        } else {
          toInsert.push({ tote_id: id, name, quantity: it.quantity || 1, notes: it.notes || null });
        }
      }
      if (toInsert.length) await supabase.from('items').insert(toInsert);

      setPendingScan(null);
      await fetchTote();
      setTab('items');
    } catch (e) { alert(t('detail.uploadFailed') + e.message); }
    setSavingScan(false);
  }

  async function saveTote(e) {
    e.preventDefault();
    await supabase.from('totes').update({
      label: editForm.label.trim() || tote.label,
      location: editForm.location.trim() || null,
      tags: editForm.tags || [],
    }).eq('id', id);
    setEditingTote(false);
    fetchTote();
  }

  async function addItem(e) {
    e.preventDefault();
    if (!newItem.trim()) return;
    await supabase.from('items').insert({ tote_id: id, name: newItem.trim(), quantity: 1 });
    setNewItem('');
    fetchTote();
  }

  async function saveItem(item) {
    await supabase.from('items')
      .update({ name: item.name, quantity: item.quantity, notes: item.notes }).eq('id', item.id);
    setEditingItem(null);
    fetchTote();
  }

  async function deleteItem(itemId) {
    await supabase.from('items').delete().eq('id', itemId);
    fetchTote();
  }

  async function deleteTote() {
    if (!confirm(t('detail.confirmDelete'))) return;
    await supabase.from('totes').delete().eq('id', id);
    navigate('/');
  }

  async function getShareLink() {
    const token = crypto.randomUUID();
    await supabase.from('totes').update({ share_token: token }).eq('id', id);
    fetchTote();
    setTab('share');
  }

  async function revokeShare() {
    await supabase.from('totes').update({ share_token: null }).eq('id', id);
    fetchTote();
  }

  function copyShareUrl() {
    navigator.clipboard.writeText(shareLink(tote.share_token));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function onDrop(e) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) analyzePhoto(file);
  }

  function toggleEditTag(tag) {
    setEditForm(f => ({
      ...f,
      tags: f.tags.includes(tag) ? f.tags.filter(t => t !== tag) : [...f.tags, tag],
    }));
  }

  if (!tote) return (
    <div className="page-loading">
      <div className="loader-dots">
        <div className="loader-dot" /><div className="loader-dot" /><div className="loader-dot" />
      </div>
      <span>{t('common.loading')}</span>
    </div>
  );

  return (
    <>
      <style>{`@media print { body > * { display: none !important; } .print-label { display: flex !important; } }`}</style>

      <div className="print-label">
        <div className="print-label-inner">
          {qrDataUrl && <img src={qrDataUrl} alt="QR" style={{ width: 160, height: 160 }} />}
          <div className="print-label-text">
            <div className="print-label-title">{tote.label}</div>
            {tote.location && <div className="print-label-loc">📍 {tote.location}</div>}
            <div className="print-label-count">{tote.items?.length || 0} items</div>
          </div>
        </div>
      </div>

      <div className="page">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <div className="back-nav" style={{ marginBottom: 0 }} onClick={() => navigate('/')}>{t('common.back')}</div>
          <div className="mobile-only" style={{ display: 'flex', gap: 8 }}>
            <button className="theme-toggle" onClick={onToggleTheme}>{theme === 'dark' ? '☀️' : '🌙'}</button>
            <LangToggle />
          </div>
        </div>

        {/* Header */}
        {editingTote && canEdit ? (
          <form onSubmit={saveTote} className="edit-tote-form">
            <div className="field">
              <label>{t('detail.label')}</label>
              <input className="input input-full" value={editForm.label}
                onChange={e => setEditForm(f => ({ ...f, label: e.target.value }))} autoFocus />
            </div>
            <div className="field">
              <label>{t('detail.location')}</label>
              <input className="input input-full" placeholder={t('detail.locationPlaceholder')}
                value={editForm.location}
                onChange={e => setEditForm(f => ({ ...f, location: e.target.value }))} />
            </div>
            <div className="field">
              <label>{t('detail.categories')}</label>
              <div className="tag-picker">
                {ALL_TAGS.map(tag => (
                  <button key={tag} type="button"
                    className={`tag-chip ${editForm.tags?.includes(tag) ? 'active' : ''}`}
                    onClick={() => toggleEditTag(tag)}
                  >{tag}</button>
                ))}
              </div>
            </div>
            <div className="modal-actions" style={{ marginTop: 12, marginBottom: 4 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingTote(false)}>{t('common.cancel')}</button>
              <button type="submit" className="btn btn-primary btn-sm">{t('common.save')}</button>
            </div>
          </form>
        ) : (
          <div className="detail-header">
            <div className="detail-tag">
              <span style={{ color: 'var(--text-3)' }}>{t('detail.tote')}</span>
              {id.slice(0, 8).toUpperCase()}
              {canEdit && (
                <button className="edit-link" onClick={() => setEditingTote(true)}>{t('detail.edit')}</button>
              )}
            </div>
            <div className="detail-title">{tote.label}</div>
            {tote.location && <div className="detail-loc">📍 {tote.location}</div>}
            {tote.tags?.length > 0 && (
              <div className="tote-tags" style={{ marginTop: 8 }}>
                {tote.tags.map(tag => <span key={tag} className="tote-tag">{tag}</span>)}
              </div>
            )}
            <div className="detail-stats">
              <div className="stat">
                <div className="stat-val">{tote.items?.length || 0}</div>
                <div className="stat-label">{t('common.items')}</div>
              </div>
              <div className="stat">
                <div className="stat-val">{tote.photos?.length || 0}</div>
                <div className="stat-label">{t('detail.scans')}</div>
              </div>
            </div>
          </div>
        )}

        {/* AI Scanner — editors and admins only (hidden while reviewing a scan) */}
        {canEdit && !pendingScan && (
          <div className="camera-section">
            <div className="section-label">{t('detail.aiScan')}</div>
            {uploading ? (
              <div className="analyzing">
                <div className="scan-animation">
                  <div className="scan-icon"><ToteIcon size={24} /></div>
                  <div className="scan-line" />
                </div>
                <div className="analyzing-title">{t('detail.scanning')}</div>
                <div className="analyzing-sub">{t('detail.scanningSub')}</div>
              </div>
            ) : (
              <>
                <button className="btn btn-camera btn-full" onClick={() => cameraRef.current.click()}>
                  {t('detail.scanCamera')}
                </button>
                <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
                  onChange={e => e.target.files[0] && analyzePhoto(e.target.files[0])} />
                <div className={`upload-area${dragOver ? ' drag-over' : ''}`}
                  onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={onDrop}
                  onClick={() => fileRef.current.click()}
                >
                  <div className="upload-icon">🖼️</div>
                  <div className="upload-text">{t('detail.uploadLibrary')}</div>
                  <div className="upload-hint">{t('detail.uploadHint')}</div>
                </div>
                <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
                  onChange={e => e.target.files[0] && analyzePhoto(e.target.files[0])} />

                {!pasteOpen ? (
                  <button className="btn btn-ghost btn-full" style={{ marginTop: 12 }} onClick={() => setPasteOpen(true)}>
                    {t('detail.pasteList')}
                  </button>
                ) : (
                  <div style={{ marginTop: 14 }}>
                    <div className="detail-loc" style={{ marginBottom: 8, lineHeight: 1.45 }}>{t('detail.pasteHint')}</div>
                    <button className="btn btn-ghost btn-sm btn-full" style={{ marginBottom: 8 }} onClick={copyClaudePrompt}>
                      {promptCopied ? t('detail.promptCopied') : t('detail.copyPrompt')}
                    </button>
                    <textarea className="input input-full" rows={6} value={pasteText}
                      placeholder={t('detail.pastePlaceholder')}
                      onChange={e => setPasteText(e.target.value)}
                      style={{ resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5, padding: '10px 14px' }} />
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <button className="btn btn-ghost btn-sm" style={{ flex: 1 }}
                        onClick={() => { setPasteOpen(false); setPasteText(''); }}>
                        {t('common.cancel')}
                      </button>
                      <button className="btn btn-primary btn-sm" style={{ flex: 1 }}
                        disabled={!pasteText.trim()} onClick={reviewPastedList}>
                        {t('detail.reviewList')}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Scan review — confirm/remove/edit detected items before saving */}
        {canEdit && pendingScan && (
          <div className="camera-section">
            <div className="section-label">{t('detail.reviewTitle')}</div>
            {pendingScan.items.length === 0 ? (
              <div className="empty-items">{t('detail.noItemsDetected')}</div>
            ) : (
              <>
                <div className="detail-loc" style={{ marginBottom: 10 }}>{t('detail.reviewHint')}</div>
                {pendingScan.items.map(item => (
                  <div key={item._id} style={{ marginBottom: 6 }}>
                    <div className="item-edit-row">
                      <input className="input" style={{ width: 60, textAlign: 'center' }} type="number" min="1"
                        value={item.quantity}
                        onChange={e => updatePendingItem(item._id, { quantity: Math.max(1, parseInt(e.target.value) || 1) })} />
                      <input className="input" style={{ flex: 1 }} value={item.name}
                        placeholder={t('detail.label')}
                        onChange={e => updatePendingItem(item._id, { name: e.target.value })} />
                      <button className="delete-btn" onClick={() => removePendingItem(item._id)} title="Remove">✕</button>
                    </div>
                    {item.notes && <div className="item-notes" style={{ paddingLeft: 4, marginTop: 2 }}>{item.notes}</div>}
                  </div>
                ))}
              </>
            )}
            {(() => {
              const validCount = pendingScan.items.filter(i => i.name.trim()).length;
              return (
                <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                  <button className="btn btn-ghost btn-sm" style={{ flex: 1 }} onClick={cancelScan} disabled={savingScan}>
                    {t('detail.discard')}
                  </button>
                  <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={confirmScan}
                    disabled={savingScan || validCount === 0}>
                    {savingScan ? t('list.creating') : t('detail.saveItems', { n: validCount, s: validCount === 1 ? '' : 's' })}
                  </button>
                </div>
              );
            })()}
          </div>
        )}

        {/* Tabs */}
        <div className="tabs">
          {[
            { key: 'items', label: t('detail.tabItems', { n: tote.items?.length || 0 }) },
            { key: 'qr', label: t('detail.tabQr') },
            { key: 'photos', label: t('detail.tabScans', { n: tote.photos?.length || 0 }) },
            { key: 'share', label: t('detail.tabShare') },
          ].map(tb => (
            <button key={tb.key} className={`tab ${tab === tb.key ? 'active' : ''}`} onClick={() => setTab(tb.key)}>
              {tb.label}
            </button>
          ))}
        </div>

        {/* Items */}
        {tab === 'items' && (
          <div className="section">
            <div className="section-label">{t('detail.itemManifest')}</div>
            {tote.items?.length === 0 ? (
              <div className="empty-items">
                {canEdit ? t('detail.noItemsEdit') : t('detail.noItemsView')}
              </div>
            ) : (
              tote.items.map(item => (
                <div key={item.id}>
                  {editingItem?.id === item.id ? (
                    <div className="item-edit-row">
                      <input className="input" style={{ flex: 1 }} value={editingItem.name}
                        onChange={e => setEditingItem(i => ({ ...i, name: e.target.value }))} />
                      <input className="input" style={{ width: 64 }} type="number" min="1" value={editingItem.quantity}
                        onChange={e => setEditingItem(i => ({ ...i, quantity: parseInt(e.target.value) || 1 }))} />
                      <button className="btn btn-primary btn-sm" onClick={() => saveItem(editingItem)}>✓</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setEditingItem(null)}>✕</button>
                    </div>
                  ) : (
                    <div className="item-row" onDoubleClick={() => canEdit && setEditingItem({ ...item })}>
                      <div className="qty-tag">×{item.quantity}</div>
                      <div style={{ flex: 1 }}>
                        <div className="item-name">{item.name}</div>
                        {item.notes && <div className="item-notes">{item.notes}</div>}
                      </div>
                      {canEdit && (
                        <>
                          <button className="edit-item-btn" onClick={() => setEditingItem({ ...item })}>✎</button>
                          <button className="delete-btn" onClick={() => deleteItem(item.id)}>✕</button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
            {canEdit && (
              <form onSubmit={addItem} className="add-item-row">
                <input className="input" placeholder={t('detail.addItemPlaceholder')} value={newItem}
                  onChange={e => setNewItem(e.target.value)} />
                <button type="submit" className="btn btn-primary btn-sm">{t('detail.add')}</button>
              </form>
            )}
          </div>
        )}

        {/* QR */}
        {tab === 'qr' && (
          <div className="section qr-box">
            <div className="section-label">{t('detail.qrTitle')}</div>
            {qrDataUrl ? (
              <>
                <div className="qr-wrap">
                  <img src={qrDataUrl} alt="QR Code" className="qr-img" />
                </div>
                <div className="qr-label">{t('detail.scanToAccess')}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <a href={qrDataUrl} download={`tote-${tote.label}-qr.png`}
                    className="btn btn-ghost btn-sm" style={{ textDecoration: 'none', flex: 1 }}>
                    {t('detail.download')}
                  </a>
                  <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => window.print()}>
                    {t('detail.printLabel')}
                  </button>
                </div>
                {canEdit && (
                  <button className="btn btn-ghost btn-sm btn-full" style={{ marginTop: 8 }} onClick={getShareLink}>
                    ↻ {t('detail.updateQr')}
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="empty-items">{t('detail.noShareLink')}</div>
                {canEdit && (
                  <button className="btn btn-primary btn-full" style={{ marginTop: 12 }} onClick={getShareLink}>
                    {t('detail.generateShareLink')}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Photos */}
        {tab === 'photos' && (
          <div className="section">
            <div className="section-label">{t('detail.scanHistory')}</div>
            {tote.photos?.length === 0 ? (
              <div className="empty-items">{t('detail.noScans')}</div>
            ) : (
              <div className="photo-grid">
                {tote.photos.map(photo => (
                  <div key={photo.id}>
                    <img src={photoUrls[photo.id]} alt="Tote photo" className="photo-thumb"
                      onError={e => { e.target.style.display = 'none'; }} />
                    <div className="photo-date">{new Date(photo.created_at).toLocaleDateString()}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Share */}
        {tab === 'share' && (
          <div className="section">
            <div className="section-label">{t('detail.shareTote')}</div>
            {tote.share_token ? (
              <>
                <div className="share-url">{shareLink(tote.share_token)}</div>
                <div className="share-hint">{t('detail.shareHint')}</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={copyShareUrl}>
                    {copied ? t('detail.copied') : t('detail.copyLink')}
                  </button>
                  {canEdit && (
                    <button className="btn btn-danger btn-sm" style={{ flex: 1 }} onClick={revokeShare}>
                      {t('detail.revoke')}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="empty-items">{t('detail.noShareLink')}</div>
                {canEdit && (
                  <button className="btn btn-primary btn-full" style={{ marginTop: 12 }} onClick={getShareLink}>
                    {t('detail.generateShareLink')}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {canEdit && (
          <div style={{ marginTop: 8 }}>
            <button className="btn btn-danger btn-full btn-sm" onClick={deleteTote}>{t('detail.deleteTote')}</button>
          </div>
        )}
      </div>
    </>
  );
}
