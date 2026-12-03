// Small fetch wrapper that attaches the JWT and surfaces API errors
export async function api(path, { method = 'GET', body } = {}) {
  const token = localStorage.getItem('token');
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

export const inr = (n) =>
  '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const TYPE_ICON = { health: '🏥', vehicle: '🚗', life: '🛡️' };

// Upload files (multipart) — don't set Content-Type, the browser adds the boundary
export async function uploadFiles(path, files, fields = {}) {
  const form = new FormData();
  [...files].forEach((f) => form.append('files', f));
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Upload failed');
  return data;
}

// Open a protected document in a new tab (needs the auth header, so fetch it as a blob)
export async function openDocument(id) {
  const win = window.open('', '_blank');
  const res = await fetch(`/api/documents/${id}`, {
    headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
  });
  if (!res.ok) { win?.close(); throw new Error('Could not open document'); }
  const url = URL.createObjectURL(await res.blob());
  if (win) win.location = url; else window.location = url;
}

export const DOC_TYPES = [
  ['bill', 'Hospital bill'],
  ['discharge_summary', 'Discharge summary'],
  ['prescription', 'Prescription'],
  ['report', 'Lab / test report'],
  ['photo', 'Photo (damage, ID etc.)'],
  ['other', 'Other'],
];

export const fileSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.ceil(b / 1024) + ' KB');
