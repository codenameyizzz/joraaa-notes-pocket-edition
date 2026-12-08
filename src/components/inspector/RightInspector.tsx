import React, { useEffect, useState } from 'react';
import {
  EnglishDialect,
  GrammarCheckResult,
  GrammarIssue,
  GrammarMode,
  NoteDocument,
} from '../../../shared/types';
import { PixelIcon } from '../icons/PixelIcon';

export type InspectorTab = 'links' | 'outline' | 'grammar';

interface RightInspectorProps {
  note: NoteDocument | null;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  grammarMode: GrammarMode;
  dialect: EnglishDialect;
  grammarResult: GrammarCheckResult | null;
  grammarBusy: boolean;
  onChangeGrammarMode: (mode: GrammarMode) => void;
  onChangeDialect: (dialect: EnglishDialect) => void;
  onRunGrammarCheck: () => void;
  onApplyGrammarFix: (issue: GrammarIssue, replacement: string) => void;
  onFocusGrammarIssue: (issue: GrammarIssue) => void;
  onOpenNote: (relPath: string) => void;
  onCreateAndOpenTarget: (targetTitle: string) => void;
  onJumpToLine: (line: number) => void;
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  note,
  activeTab,
  onChangeTab,
  grammarMode,
  dialect,
  grammarResult,
  grammarBusy,
  onChangeGrammarMode,
  onChangeDialect,
  onRunGrammarCheck,
  onApplyGrammarFix,
  onFocusGrammarIssue,
  onOpenNote,
  onCreateAndOpenTarget,
  onJumpToLine,
}) => {
  const [issueFilter, setIssueFilter] = useState<'all' | 'grammar' | 'academic'>('all');

  useEffect(() => {
    setIssueFilter('all');
  }, [note?.path]);

  const filteredIssues = (grammarResult?.issues || []).filter((iss) => {
    if (issueFilter === 'grammar') return iss.category === 'grammar' || iss.category === 'spelling' || iss.category === 'punctuation';
    if (issueFilter === 'academic') return iss.category === 'academic' || iss.category === 'style' || iss.category === 'structure';
    return true;
  });

  const issueCount = grammarResult?.counts.total ?? 0;
  const metrics = grammarResult?.metrics;

  return (
    <aside className="hw-inspector">
      <div className="panel-tabs">
        <button
          type="button"
          className={`panel-tab ${activeTab === 'links' ? 'is-active' : ''}`}
          onClick={() => onChangeTab('links')}
        >
          <PixelIcon name="link" />
          <span>LINKS</span>
        </button>
        <button
          type="button"
          className={`panel-tab ${activeTab === 'outline' ? 'is-active' : ''}`}
          onClick={() => onChangeTab('outline')}
        >
          <PixelIcon name="outline" />
          <span>TOC</span>
        </button>
        <button
          type="button"
          className={`panel-tab ${activeTab === 'grammar' ? 'is-active' : ''}`}
          onClick={() => onChangeTab('grammar')}
          title="Offline English Grammar & IELTS Writing Coach"
        >
          <span>IELTS</span>
          {grammarMode !== 'off' && issueCount > 0 && (
            <span
              style={{
                background: 'var(--accent)',
                color: 'var(--paper-bg)',
                padding: '0 4px',
                fontSize: '10px',
              }}
            >
              {issueCount}
            </span>
          )}
        </button>
      </div>

      <div className="panel-scroll">
        {!note ? (
          <div className="hw-lcd" style={{ padding: '10px', textAlign: 'center' }}>
            NO ACTIVE NOTE
          </div>
        ) : activeTab === 'links' ? (
          <>
            <div className="hw-section-label">
              <span>BACKLINKS</span>
              <span>{note.backlinks.length}</span>
            </div>

            {note.backlinks.length === 0 ? (
              <div
                style={{
                  fontFamily: 'var(--font-editor)',
                  fontSize: '11px',
                  color: 'var(--paper-muted)',
                  padding: '4px 2px 12px 2px',
                }}
              >
                No notes link to [[{note.title}]] yet.
              </div>
            ) : (
              note.backlinks.map((bl, idx) => (
                <div
                  key={`${bl.sourcePath}-${bl.line}-${idx}`}
                  className="hw-list-card"
                  onClick={() => onOpenNote(bl.sourcePath)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <PixelIcon name="note" />
                    <span style={{ fontFamily: 'var(--font-editor)', fontSize: '12px', fontWeight: 700 }}>
                      {bl.sourceTitle}
                    </span>
                  </div>
                  <div
                    style={{
                      fontFamily: 'var(--font-editor)',
                      fontSize: '11px',
                      color: 'var(--paper-muted)',
                      lineHeight: 1.4,
                    }}
                  >
                    {bl.snippet}
                  </div>
                  <div style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--lcd-2)' }}>
                    LINE {bl.line}
                  </div>
                </div>
              ))
            )}

            <div className="hw-section-label" style={{ marginTop: '10px' }}>
              <span>OUTGOING LINKS</span>
              <span>{note.outgoingLinks.length}</span>
            </div>

            {note.outgoingLinks.length === 0 ? (
              <div style={{ fontFamily: 'var(--font-editor)', fontSize: '11px', color: 'var(--paper-muted)' }}>
                Type [[Note Name]] to connect ideas.
              </div>
            ) : (
              note.outgoingLinks.map((out, idx) => (
                <div
                  key={`${out.target}-${idx}`}
                  className="tree-row"
                  onClick={() => {
                    if (out.resolvedPath) {
                      onOpenNote(out.resolvedPath);
                    } else {
                      onCreateAndOpenTarget(out.target);
                    }
                  }}
                >
                  <PixelIcon
                    name={out.resolvedPath ? 'link' : 'note-plus'}
                    color={out.resolvedPath ? undefined : 'var(--accent)'}
                  />
                  <span className="tree-row-label">{out.alias || out.target}</span>
                  {!out.resolvedPath && (
                    <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--accent)' }}>
                      NEW
                    </span>
                  )}
                </div>
              ))
            )}
          </>
        ) : activeTab === 'outline' ? (
          <>
            <div className="hw-section-label">
              <span>OUTLINE / TOC</span>
              <span>{note.outline.length}</span>
            </div>

            {note.outline.length === 0 ? (
              <div style={{ fontFamily: 'var(--font-editor)', fontSize: '11px', color: 'var(--paper-muted)' }}>
                Add # Headings to generate document TOC.
              </div>
            ) : (
              note.outline.map((h, i) => (
                <div
                  key={`${h.line}-${i}`}
                  className="tree-row"
                  style={{ paddingLeft: `${(h.level - 1) * 12 + 6}px` }}
                  onClick={() => onJumpToLine(h.line)}
                >
                  <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--accent)' }}>
                    H{h.level}
                  </span>
                  <span className="tree-row-label">{h.text}</span>
                </div>
              ))
            )}
          </>
        ) : (
          /* Offline English Grammar & IELTS Coach Tab */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div className="hw-section-label" style={{ marginBottom: 0 }}>
              <span>OFFLINE EN / IELTS</span>
              <span>{grammarBusy ? 'SCAN...' : grammarResult ? `${grammarResult.elapsedMs}MS` : 'READY'}</span>
            </div>

            {/* Mode Switch */}
            <div className="hw-segmented" style={{ width: '100%' }}>
              {(
                [
                  { id: 'off', label: 'OFF' },
                  { id: 'general', label: 'GEN' },
                  { id: 'ielts_t1', label: 'T1' },
                  { id: 'ielts_t2', label: 'T2' },
                ] as Array<{ id: GrammarMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  style={{ flex: 1, padding: '0 4px' }}
                  className={grammarMode === m.id ? 'is-active' : ''}
                  onClick={() => onChangeGrammarMode(m.id)}
                  title={
                    m.id === 'ielts_t1'
                      ? 'IELTS Writing Task 1 (150+ words, Academic)'
                      : m.id === 'ielts_t2'
                        ? 'IELTS Writing Task 2 (250+ words, Academic Essay)'
                        : m.id === 'general'
                          ? 'General English Grammar & Spelling'
                          : 'Turn off English grammar checking'
                  }
                >
                  {m.label}
                </button>
              ))}
            </div>

            {grammarMode === 'off' ? (
              <div className="hw-lcd hw-lcd--textured" style={{ padding: '10px', lineHeight: 1.5 }}>
                <div>GRAMMAR ENGINE: STANDBY</div>
                <div style={{ marginTop: '6px', color: 'var(--lcd-2)' }}>
                  PILIH [GEN], [T1] (IELTS 150W), ATAU [T2] (IELTS 250W) UNTUK MULAI PEMERIKSAAN 100% OFFLINE.
                </div>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <div className="hw-segmented">
                    <button
                      type="button"
                      className={dialect === 'uk' ? 'is-active' : ''}
                      onClick={() => onChangeDialect('uk')}
                      title="British English (IELTS Standard)"
                    >
                      UK
                    </button>
                    <button
                      type="button"
                      className={dialect === 'us' ? 'is-active' : ''}
                      onClick={() => onChangeDialect('us')}
                      title="American English"
                    >
                      US
                    </button>
                  </div>

                  <button
                    type="button"
                    className="hw-btn hw-btn--sm"
                    disabled={grammarBusy}
                    onClick={onRunGrammarCheck}
                  >
                    <PixelIcon name="check" />
                    <span>CHECK</span>
                  </button>
                </div>

                {/* 4-Tone Olive LCD IELTS Telemetry */}
                {metrics && (
                  <div className="hw-lcd hw-lcd--textured" style={{ padding: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                      <span>
                        WORDS: {metrics.wordCount}
                        {metrics.targetWords > 0 ? `/${metrics.targetWords}` : ''}
                      </span>
                      <span>
                        {metrics.estimatedBand > 0 ? `EST BAND ${metrics.estimatedBand.toFixed(1)}` : 'WRITE 20+W'}
                      </span>
                    </div>

                    <div style={{ marginTop: '4px', color: 'var(--lcd-2)', fontSize: '10px' }}>
                      PARA {metrics.paragraphCount} • SENT {metrics.sentenceCount} (AVG {metrics.avgSentenceLength}W)
                    </div>
                    <div style={{ marginTop: '2px', color: 'var(--lcd-2)', fontSize: '10px' }}>
                      COMPLEX {metrics.complexSentencePct}% • LEX DIV {metrics.lexicalDiversityPct}% • LINKERS{' '}
                      {metrics.academicLinkersCount}
                    </div>

                    {metrics.estimatedBand > 0 && (
                      <>
                        <div className="ielts-score-grid">
                          <div className="ielts-score-cell">
                            <div>TR</div>
                            <div className="ielts-score-val">{metrics.trScore.toFixed(1)}</div>
                          </div>
                          <div className="ielts-score-cell">
                            <div>CC</div>
                            <div className="ielts-score-val">{metrics.ccScore.toFixed(1)}</div>
                          </div>
                          <div className="ielts-score-cell">
                            <div>LR</div>
                            <div className="ielts-score-val">{metrics.lrScore.toFixed(1)}</div>
                          </div>
                          <div className="ielts-score-cell">
                            <div>GRA</div>
                            <div className="ielts-score-val">{metrics.graScore.toFixed(1)}</div>
                          </div>
                        </div>
                        <div style={{ marginTop: '4px', fontSize: '9px', color: 'var(--lcd-2)', textAlign: 'center' }}>
                          OFFLINE PRACTICE ESTIMATE
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* IELTS Structure & Coaching Tips */}
                {metrics && metrics.coachingTips.length > 0 && (
                  <div
                    style={{
                      border: '2px solid var(--shell-ink)',
                      background: 'var(--paper-bg)',
                      padding: '6px 8px',
                      boxShadow: 'inset 4px 0 0 var(--lcd-2)',
                    }}
                  >
                    <div style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', marginBottom: '4px' }}>
                      IELTS STRUCTURE COACH
                    </div>
                    {metrics.coachingTips.map((tip, i) => (
                      <div
                        key={i}
                        style={{
                          fontFamily: 'var(--font-editor)',
                          fontSize: '11px',
                          lineHeight: 1.4,
                          marginBottom: '4px',
                          color: 'var(--paper-ink)',
                        }}
                      >
                        • {tip}
                      </div>
                    ))}
                  </div>
                )}

                {/* Repeated Words Warning */}
                {metrics && metrics.repeatedWords.length > 0 && (
                  <div
                    style={{
                      border: '2px solid var(--paper-rule)',
                      background: 'var(--paper-subtle)',
                      padding: '6px 8px',
                    }}
                  >
                    <div style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', marginBottom: '4px' }}>
                      REPEATED WORDS (PARAPHRASE)
                    </div>
                    {metrics.repeatedWords.map((rw) => (
                      <div key={rw.word} style={{ fontFamily: 'var(--font-editor)', fontSize: '11px', marginBottom: '2px' }}>
                        <strong>{rw.word}</strong> ({rw.count}x)
                        {rw.synonyms.length > 0 ? ` → ${rw.synonyms.slice(0, 3).join(', ')}` : ''}
                      </div>
                    ))}
                  </div>
                )}

                {/* Issues Filter & List */}
                <div className="hw-section-label" style={{ marginBottom: 0 }}>
                  <span>ISSUES ({filteredIssues.length})</span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {(['all', 'grammar', 'academic'] as const).map((f) => (
                      <span
                        key={f}
                        onClick={() => setIssueFilter(f)}
                        style={{
                          cursor: 'pointer',
                          color: issueFilter === f ? 'var(--accent)' : 'var(--shell-shadow)',
                          textDecoration: issueFilter === f ? 'underline' : 'none',
                        }}
                      >
                        {f.toUpperCase()}
                      </span>
                    ))}
                  </div>
                </div>

                {filteredIssues.length === 0 ? (
                  <div className="hw-lcd" style={{ padding: '8px', textAlign: 'center' }}>
                    {grammarBusy ? 'ANALYSING TEXT...' : 'NO ISSUES DETECTED'}
                  </div>
                ) : (
                  filteredIssues.map((iss) => {
                    const isAcad = iss.category === 'academic' || iss.category === 'style' || iss.category === 'structure';
                    return (
                      <div
                        key={iss.id}
                        className={`grammar-issue-card ${isAcad ? 'is-academic' : ''}`}
                        onClick={() => onFocusGrammarIssue(iss)}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span
                            style={{
                              fontFamily: 'var(--font-chrome)',
                              fontSize: '10px',
                              color: isAcad ? 'var(--lcd-2)' : 'var(--accent)',
                            }}
                          >
                            {iss.ruleKind.toUpperCase().slice(0, 20)}
                          </span>
                          <span style={{ fontFamily: 'var(--font-chrome)', fontSize: '10px', color: 'var(--paper-muted)' }}>
                            LN {iss.line}
                          </span>
                        </div>

                        <div style={{ fontFamily: 'var(--font-editor)', fontSize: '11px', fontWeight: 700 }}>
                          &ldquo;{iss.problemText}&rdquo;
                        </div>

                        <div style={{ fontFamily: 'var(--font-editor)', fontSize: '11px', color: 'var(--paper-muted)', lineHeight: 1.35 }}>
                          {iss.message}
                        </div>

                        {iss.suggestions.length > 0 && (
                          <div className="grammar-sug-row" onClick={(e) => e.stopPropagation()}>
                            {iss.suggestions.map((sug, sIdx) => (
                              <button
                                key={sIdx}
                                type="button"
                                className="grammar-sug-btn"
                                onClick={() => onApplyGrammarFix(iss, sug)}
                                title={`Replace with "${sug}"`}
                              >
                                {sug === '' ? '(remove)' : sug}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
