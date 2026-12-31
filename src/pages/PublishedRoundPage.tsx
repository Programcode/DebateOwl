import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { OwlMark } from '@/components/brand/Owl';
import Footer from '@/components/landing/Footer';
import { MAIN_CONTENT_ID, SkipLink } from '@/components/layout/SkipLink';
import { Exchange } from '@/components/ai-debate/MiniRound';
import { Button } from '@/components/ui/button';
import site from '@/config/site.json';
import { deleteTokenFor, unpublishDemoRound } from '@/lib/ai-debate-demo';
import {
  fetchPublishedRound,
  publishedRoundPath,
  roundDescription,
  roundTitle,
  sideLabel,
  type PublishedRound,
} from '@/lib/published-rounds';
import { useDataPageHead } from '@/lib/seo/use-page-head';

const publishedOn = (round: PublishedRound) =>
  new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(round.publishedAt));

function PublishedRoundView({ round, owner }: { round: PublishedRound; owner: ReactNode }) {
  const { t } = useTranslation('tools');
  const opponent = round.side === 'for' ? 'Against' : 'For';
  return (
    <div className="min-h-screen bg-background">
      <SkipLink />
      <header className="border-b border-border/60">
        <div className="container flex h-14 items-center justify-between gap-4 px-4">
          <Link to="/" aria-label={t('translation:common.homeLink')} className="flex items-center gap-2 rounded-md pointer-coarse:min-h-11">
            <OwlMark size={32} alt={t('translation:common.logoAlt')} />
            <span className="font-display text-lg font-[600] tracking-[-0.01em] text-heading">{site.product}</span>
          </Link>
          <Link to="/ai-debate" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11">
            Try the mini round
          </Link>
        </div>
      </header>
      <main id={MAIN_CONTENT_ID} className="container mx-auto px-4 pb-16 pt-6 focus-visible:outline-hidden">
        <nav aria-label={t('layout.breadcrumb')} className="text-sm text-muted-foreground">
          <ol className="flex flex-wrap items-center gap-1">
            <li><Link to="/" className="inline-flex min-h-6 items-center hover:text-foreground pointer-coarse:min-h-11">{site.product}</Link></li>
            <li aria-hidden="true">/</li>
            <li><Link to="/ai-debate" className="inline-flex min-h-6 items-center hover:text-foreground pointer-coarse:min-h-11">AI debate partner</Link></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="text-foreground">Published round</li>
          </ol>
        </nav>
        <article className="mx-auto mt-6 max-w-[68ch] space-y-7 wrap-anywhere">
          <header>
            <p className="text-sm font-bold text-primary">Practice round · {publishedOn(round)}</p>
            <h1 className="mt-2 text-balance font-display text-3xl font-semibold text-heading sm:text-4xl" data-testid="published-motion">{round.motion}</h1>
            <p className="mt-3 text-muted-foreground">
              Debater <strong className="text-foreground">{sideLabel(round.side)}</strong> · AI opponent <strong className="text-foreground">{opponent}</strong>
            </p>
          </header>
          {round.turns.map((turn, index) => (
            <section key={index} className="space-y-3">
              <h2 className="font-display text-2xl font-semibold text-heading">{index === 0 ? 'Opening argument' : 'Reply'}</h2>
              <Exchange label={index === 0 ? 'Debater’s argument' : 'Debater’s reply'} {...turn} />
            </section>
          ))}
          {owner}
          <section className="border-t border-border pt-5">
            <h2 className="font-display text-xl font-semibold text-heading">What would you say next?</h2>
            <p className="mt-2 leading-7">Pick one objection and answer it with an example. Check any facts before quoting the AI in a speech.</p>
            <Link to="/ai-debate" className="mt-3 inline-block font-semibold text-primary underline underline-offset-4">Try a free practice round</Link>
          </section>
          <p className="text-sm text-muted-foreground">
            A visitor chose to publish this exchange. To report a concern, send the page link to <a href={`mailto:${site.contactEmail}`} className="underline underline-offset-4">{site.contactEmail}</a>.
          </p>
        </article>
      </main>
      <Footer />
    </div>
  );
}

/** Unpublish, for the browser that published the round. */
function OwnerControls({ slug, onRemoved }: { slug: string; onRemoved: () => void }) {
  const [token] = useState(() => deleteTokenFor(slug));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  if (!token) return null;
  async function unpublish() {
    setPending(true);
    setError(false);
    try {
      await unpublishDemoRound(slug, token!);
      onRemoved();
    } catch {
      setError(true);
      setPending(false);
    }
  }
  return (
    <div className="rounded-xl border border-border p-4 text-sm" data-testid="published-owner">
      <p className="text-foreground">You published this round from this browser.</p>
      <Button type="button" variant="outline" className="mt-3" onClick={unpublish} disabled={pending}>Unpublish this round</Button>
      {error && <p role="alert" className="mt-2 font-medium text-destructive">The page could not be taken down. Try again in a minute.</p>}
    </div>
  );
}

type State =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error' }
  | { status: 'ready'; round: PublishedRound };

export default function PublishedRoundPage() {
  const { slug = '' } = useParams();
  return <Round key={slug} slug={slug} />;
}

function Round({ slug }: { slug: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedRound(slug, controller.signal).then((round) => {
      if (!controller.signal.aborted) setState(round ? { status: 'ready', round } : { status: 'missing' });
    }, () => {
      if (!controller.signal.aborted) setState({ status: 'error' });
    });
    return () => controller.abort();
  }, [slug]);

  const head = state.status === 'ready' ? {
    title: roundTitle(state.round),
    description: roundDescription(state.round),
    canonicalPath: state.round.indexable ? publishedRoundPath(slug) : undefined,
  } : null;
  useDataPageHead(head);

  if (state.status === 'ready') {
    return (
      <PublishedRoundView
        round={state.round}
        owner={<OwnerControls slug={slug} onRemoved={() => setState({ status: 'missing' })} />}
      />
    );
  }
  return (
    <div className="min-h-screen bg-background">
      <main id={MAIN_CONTENT_ID} className="container mx-auto max-w-[68ch] px-4 py-16 focus-visible:outline-hidden">
        {state.status === 'loading' ? (
          <p className="text-muted-foreground" role="status">Loading the round…</p>
        ) : (
          <>
            <h1 className="text-2xl font-bold tracking-tight text-foreground" data-testid="published-missing">
              {state.status === 'missing' ? 'This round is not published' : 'This round could not be loaded'}
            </h1>
            <p className="mt-3 text-muted-foreground">
              {state.status === 'missing'
                ? 'The visitor who published it may have taken it down, or the link is wrong.'
                : 'Check your connection and reload the page.'}
            </p>
            <Link to="/ai-debate" className="mt-6 inline-block text-primary underline underline-offset-4">Argue a round against the AI</Link>
          </>
        )}
      </main>
    </div>
  );
}
