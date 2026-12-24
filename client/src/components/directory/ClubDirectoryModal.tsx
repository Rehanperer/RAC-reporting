import React, { useState } from 'react';
import { Plus, Trash2, Users, Building2, Handshake, Download } from 'lucide-react';
import type {
  ClubDirectory,
  DirectoryMember,
  DirectoryPartner,
  ReportData,
} from '../../../../shared/types';

interface ClubDirectoryModalProps {
  directory: ClubDirectory;
  currentReport: ReportData;
  embedded?: boolean;
  onSaveDirectory: (next: ClubDirectory) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type DirTab = 'members' | 'clubs' | 'partners';

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const ClubDirectoryModal: React.FC<ClubDirectoryModalProps> = ({
  directory,
  currentReport,
  embedded = false,
  onSaveDirectory,
  onClose,
  onNotify,
}) => {
  const [tab, setTab] = useState<DirTab>('members');
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [showBulk, setShowBulk] = useState(false);

  const [clubInput, setClubInput] = useState('');
  const [partnerName, setPartnerName] = useState('');
  const [partnerKind, setPartnerKind] = useState<'partner' | 'beneficiary'>('partner');

  const addMember = () => {
    if (!memberName.trim()) return;
    const exists = directory.members.some(
      (m) => m.name.toLowerCase() === memberName.trim().toLowerCase()
    );
    if (exists) {
      onNotify('Member already exists in directory.');
      return;
    }
    const key = `member:${memberName.trim().toLowerCase()}`;
    const next: ClubDirectory = {
      ...directory,
      members: [
        ...directory.members,
        { id: uid('mem'), name: memberName.trim(), defaultRole: memberRole.trim() },
      ],
      ignoredKeys: (directory.ignoredKeys ?? []).filter((k) => k !== key),
    };
    onSaveDirectory(next);
    setMemberName('');
    setMemberRole('');
  };

  const handleBulkAddMembers = () => {
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const existingNames = new Set(directory.members.map((m) => m.name.toLowerCase()));
    const added: DirectoryMember[] = [];
    for (const line of lines) {
      const parts = line.split(/[,|\t–—-]+/).map((p) => p.trim());
      const name = parts[0];
      const role = parts.slice(1).join(' - ');
      if (!name || existingNames.has(name.toLowerCase())) continue;
      existingNames.add(name.toLowerCase());
      added.push({ id: uid('mem'), name, defaultRole: role });
    }
    if (added.length > 0) {
      onSaveDirectory({ ...directory, members: [...directory.members, ...added] });
      onNotify(`Added ${added.length} member(s) to Club Directory.`);
    } else {
      onNotify('No new unique members found in pasted text.');
    }
    setBulkText('');
    setShowBulk(false);
  };

  const addClub = () => {
    const val = clubInput.trim();
    if (!val) return;
    if (directory.rotaractClubs.some((c) => c.toLowerCase() === val.toLowerCase())) {
      onNotify('Club already in directory.');
      return;
    }
    const key = `club:${val.toLowerCase()}`;
    onSaveDirectory({
      ...directory,
      rotaractClubs: [...directory.rotaractClubs, val],
      ignoredKeys: (directory.ignoredKeys ?? []).filter((k) => k !== key),
    });
    setClubInput('');
  };

  const addPartner = () => {
    const val = partnerName.trim();
    if (!val) return;
    if (
      directory.partners.some(
        (p) => p.name.toLowerCase() === val.toLowerCase() && p.kind === partnerKind
      )
    ) {
      onNotify('Entry already exists in directory.');
      return;
    }
    const key = `${partnerKind}:${val.toLowerCase()}`;
    const item: DirectoryPartner = { id: uid('prt'), name: val, kind: partnerKind };
    onSaveDirectory({
      ...directory,
      partners: [...directory.partners, item],
      ignoredKeys: (directory.ignoredKeys ?? []).filter((k) => k !== key),
    });
    setPartnerName('');
  };

  const harvestFromCurrentReport = () => {
    const existingMemberNames = new Set(directory.members.map((m) => m.name.toLowerCase()));
    const newMembers: DirectoryMember[] = [];

    for (const ch of currentReport.chairs) {
      const nm = ch.trim();
      if (nm && !existingMemberNames.has(nm.toLowerCase())) {
        existingMemberNames.add(nm.toLowerCase());
        newMembers.push({ id: uid('mem'), name: nm, defaultRole: 'Project Chair' });
      }
    }
    for (const c of currentReport.committee) {
      const nm = c.name.trim();
      if (nm && !existingMemberNames.has(nm.toLowerCase())) {
        existingMemberNames.add(nm.toLowerCase());
        newMembers.push({ id: uid('mem'), name: nm, defaultRole: c.role.trim() });
      }
    }

    const existingClubs = new Set(directory.rotaractClubs.map((c) => c.toLowerCase()));
    const newClubs: string[] = [];
    for (const r of currentReport.rotaractAttendance) {
      const cn = r.clubName.trim();
      if (cn && !existingClubs.has(cn.toLowerCase())) {
        existingClubs.add(cn.toLowerCase());
        newClubs.push(cn);
      }
    }

    const existingPartners = new Set(
      directory.partners.map((p) => `${p.kind}:${p.name.toLowerCase()}`)
    );
    const newPartners: DirectoryPartner[] = [];
    for (const b of currentReport.beneficiaries) {
      const nm = b.trim();
      if (nm && !existingPartners.has(`beneficiary:${nm.toLowerCase()}`)) {
        existingPartners.add(`beneficiary:${nm.toLowerCase()}`);
        newPartners.push({ id: uid('prt'), name: nm, kind: 'beneficiary' });
      }
    }
    for (const pt of currentReport.partners) {
      const nm = pt.trim();
      if (nm && !existingPartners.has(`partner:${nm.toLowerCase()}`)) {
        existingPartners.add(`partner:${nm.toLowerCase()}`);
        newPartners.push({ id: uid('prt'), name: nm, kind: 'partner' });
      }
    }

    const totalAdded = newMembers.length + newClubs.length + newPartners.length;
    if (totalAdded === 0) {
      onNotify('Everything in the current report is already saved in your directory.');
      return;
    }

    onSaveDirectory({
      members: [...directory.members, ...newMembers],
      rotaractClubs: [...directory.rotaractClubs, ...newClubs],
      partners: [...directory.partners, ...newPartners],
    });
    onNotify(
      `Saved ${newMembers.length} member(s), ${newClubs.length} club(s), and ${newPartners.length} partner/beneficiary entry(s).`
    );
  };

  const content = (
    <div
      className={embedded ? 'embedded-panel-card' : 'modal-card'}
      style={embedded ? undefined : { maxWidth: 660 }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="modal-header">
        <div>
          <strong>Club Directory &amp; Frequent Partners</strong>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Auto-updates from your reports and stays synced with your workspace.
          </div>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={harvestFromCurrentReport}
          title="Copy all members, clubs, and partners from the active report into your directory"
        >
          <Download size={13} /> Save from Current Report
        </button>
      </div>

        <div style={{ padding: '10px 18px 0', borderBottom: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            className={`dir-tab ${tab === 'members' ? 'active' : ''}`}
            onClick={() => setTab('members')}
          >
            <Users size={13} /> Members ({directory.members.length})
          </button>
          <button
            type="button"
            className={`dir-tab ${tab === 'clubs' ? 'active' : ''}`}
            onClick={() => setTab('clubs')}
          >
            <Building2 size={13} /> Rotaract Clubs ({directory.rotaractClubs.length})
          </button>
          <button
            type="button"
            className={`dir-tab ${tab === 'partners' ? 'active' : ''}`}
            onClick={() => setTab('partners')}
          >
            <Handshake size={13} /> Partners & Beneficiaries ({directory.partners.length})
          </button>
        </div>

        <div className="modal-body">
          {tab === 'members' && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                <input
                  className="input"
                  style={{ flex: '1 1 160px', minWidth: 0 }}
                  placeholder="Member full name..."
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addMember()}
                />
                <input
                  className="input"
                  style={{ flex: '1 1 160px', minWidth: 0 }}
                  placeholder="Default role (e.g., PR Lead)"
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addMember()}
                />
                <button type="button" className="btn btn-primary" onClick={addMember}>
                  <Plus size={14} /> Add
                </button>
              </div>

              <div style={{ marginBottom: 12 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowBulk((v) => !v)}
                >
                  {showBulk ? 'Hide Bulk Paste' : 'Bulk Paste Roster (Name, Role per line)'}
                </button>
                {showBulk && (
                  <div style={{ marginTop: 8 }}>
                    <textarea
                      className="textarea"
                      rows={4}
                      placeholder={'Amaya Perera, Project Chair\nKasun Silva, Logistics Lead\nNimal Fernando, PR Coordinator'}
                      value={bulkText}
                      onChange={(e) => setBulkText(e.target.value)}
                    />
                    <div style={{ marginTop: 6, display: 'flex', justifyContent: 'flex-end' }}>
                      <button type="button" className="btn btn-sm btn-primary" onClick={handleBulkAddMembers}>
                        Import Roster Lines
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {directory.members.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '14px 0' }}>
                  No saved members yet. Add members above or click "Save from Current Report".
                </div>
              ) : (
                <div className="table-scroll" tabIndex={0} role="region" aria-label="Club Directory Members">
                <table className="data-table" style={{ minWidth: 360 }}>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Default Role</th>
                      <th style={{ width: 42 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {directory.members.map((m) => (
                      <tr key={m.id}>
                        <td style={{ fontWeight: 500 }}>{m.name}</td>
                        <td style={{ color: 'var(--text-secondary)' }}>{m.defaultRole || '—'}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-icon btn-danger"
                            onClick={() => {
                              const key = `member:${m.name.trim().toLowerCase()}`;
                              onSaveDirectory({
                                ...directory,
                                members: directory.members.filter((x) => x.id !== m.id),
                                ignoredKeys: Array.from(new Set([...(directory.ignoredKeys ?? []), key])),
                              });
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </>
          )}

          {tab === 'clubs' && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                <input
                  className="input"
                  style={{ flex: '1 1 200px', minWidth: 0 }}
                  placeholder="e.g., Rotaract Club of Colombo Uptown"
                  value={clubInput}
                  onChange={(e) => setClubInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addClub()}
                />
                <button type="button" className="btn btn-primary" onClick={addClub}>
                  <Plus size={14} /> Add Club
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {directory.rotaractClubs.map((club) => (
                  <div
                    key={club}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '7px 10px',
                      borderRadius: 7,
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <span>{club}</span>
                    <button
                      type="button"
                      className="btn btn-sm btn-icon btn-danger"
                      onClick={() => {
                        const key = `club:${club.trim().toLowerCase()}`;
                        onSaveDirectory({
                          ...directory,
                          rotaractClubs: directory.rotaractClubs.filter((c) => c !== club),
                          ignoredKeys: Array.from(new Set([...(directory.ignoredKeys ?? []), key])),
                        });
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'partners' && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                <input
                  className="input"
                  style={{ flex: '1 1 180px', minWidth: 0 }}
                  placeholder="Organization, sponsor, or beneficiary group..."
                  value={partnerName}
                  onChange={(e) => setPartnerName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addPartner()}
                />
                <select
                  className="select"
                  style={{ width: 140, flexShrink: 0 }}
                  value={partnerKind}
                  onChange={(e) => setPartnerKind(e.target.value as 'partner' | 'beneficiary')}
                >
                  <option value="partner">Partner</option>
                  <option value="beneficiary">Beneficiary</option>
                </select>
                <button type="button" className="btn btn-primary" onClick={addPartner}>
                  <Plus size={14} /> Add
                </button>
              </div>
              {directory.partners.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '14px 0' }}>
                  No saved partners or beneficiaries yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {directory.partners.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '7px 10px',
                        borderRadius: 7,
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          className="nav-badge"
                          style={{
                            background: p.kind === 'partner' ? 'var(--accent-soft)' : 'var(--success-soft)',
                            color: p.kind === 'partner' ? 'var(--accent)' : 'var(--success)',
                          }}
                        >
                          {p.kind}
                        </span>
                        <span>{p.name}</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-icon btn-danger"
                        onClick={() => {
                          const key = `${p.kind}:${p.name.trim().toLowerCase()}`;
                          onSaveDirectory({
                            ...directory,
                            partners: directory.partners.filter((x) => x.id !== p.id),
                            ignoredKeys: Array.from(new Set([...(directory.ignoredKeys ?? []), key])),
                          });
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {!embedded && (
          <div className="modal-footer">
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        )}
    </div>
  );

  if (embedded) return content;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      {content}
    </div>
  );
};
