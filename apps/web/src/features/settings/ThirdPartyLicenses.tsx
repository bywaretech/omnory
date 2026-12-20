import { useServices } from '../../app/services';
import { useEffect, useState } from 'react';
import { useI18nStore } from '../../i18n';
type Entry = {
  ecosystem: string;
  name: string;
  version: string;
  license: string;
  repository: string;
  licenseUrl: string;
};
export function ThirdPartyLicenses() {
  const services = useServices();
  const pt = useI18nStore((s) => s.locale === 'pt-BR');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [status, setStatus] = useState('loading');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/legal/third-party.json', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('unavailable');
        return r.json() as Promise<{ packages: Entry[] }>;
      })
      .then((r) => {
        setEntries(r.packages);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error');
      });
    return () => controller.abort();
  }, []);
  const filtered = entries.filter((p) =>
    `${p.name} ${p.license}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <section className="third-party" aria-labelledby="third-party-title">
      <header className="license-heading">
        <div>
          <h3 id="third-party-title">
            {pt ? 'Feito com código aberto' : 'Built with open source'}
          </h3>
          <p className="ui-hint">
            {pt
              ? 'Conheça os projetos que fazem parte do Omnory.'
              : 'Meet the projects behind Omnory.'}
          </p>
        </div>
        <span className="license-count">{entries.length}</span>
      </header>
      <label className="ui-field">
        <span className="ui-label">
          {pt ? 'Buscar componente ou licença' : 'Search component or license'}
        </span>
        <input
          className="ui-input"
          type="search"
          placeholder={pt ? 'React, Tiptap, MIT…' : 'React, Tiptap, MIT…'}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
      </label>
      {status === 'loading' && <p role="status">{pt ? 'Carregando…' : 'Loading…'}</p>}
      {status === 'error' && (
        <p role="alert">
          {pt
            ? 'Não foi possível carregar. Reabra esta seção.'
            : 'Could not load. Reopen this section.'}
        </p>
      )}
      <div className="license-rows">
        {filtered.slice(page * 20, (page + 1) * 20).map((p) => (
          <article className="license-row" key={`${p.ecosystem}:${p.name}@${p.version}`}>
            <div>
              <strong>{p.name}</strong>
              <span>
                {p.version} · {p.ecosystem}
              </span>
            </div>
            <span className="license-badge">{p.license}</span>
            <nav aria-label={p.name}>
              {/^https:\/\//.test(p.repository) && (
                <a
                  href={p.repository}
                  onClick={(e) => {
                    e.preventDefault();
                    void services.platform.openExternal(p.repository);
                  }}
                  target="_blank"
                  rel="noreferrer"
                >
                  {pt ? 'Projeto' : 'Project'} ↗
                </a>
              )}
              <a
                href={p.licenseUrl}
                onClick={(e) => {
                  e.preventDefault();
                  void services.platform.openExternal(p.licenseUrl);
                }}
                target="_blank"
                rel="noreferrer"
              >
                {pt ? 'Licença' : 'License'} ↗
              </a>
            </nav>
          </article>
        ))}
      </div>
      {status === 'ready' && (
        <footer className="license-pagination">
          <span role="status">
            {filtered.length
              ? `${page * 20 + 1}–${Math.min((page + 1) * 20, filtered.length)} / ${filtered.length}`
              : pt
                ? 'Nenhum componente encontrado.'
                : 'No components found.'}
          </span>
          <div>
            <button className="ui-btn" disabled={!page} onClick={() => setPage(page - 1)}>
              {pt ? 'Anterior' : 'Previous'}
            </button>
            <button
              className="ui-btn"
              disabled={(page + 1) * 20 >= filtered.length}
              onClick={() => setPage(page + 1)}
            >
              {pt ? 'Próxima' : 'Next'}
            </button>
          </div>
        </footer>
      )}
    </section>
  );
}
