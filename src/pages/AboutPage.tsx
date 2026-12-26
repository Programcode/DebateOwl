import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import site from '@/config/site.json';
import { PublicPageShell } from '@/components/layout/PublicPageShell';
import { formatPlanPrice, PRO_MONTHLY_PRICE, TRIAL_DAYS } from '@/lib/billing/plan';
import { usePageHead } from '@/lib/seo/use-page-head';

const linkClass = 'font-medium text-primary underline underline-offset-4 hover:text-primary/80';
/** Verified facts only: no user counts, testimonials, partnerships or outcome claims. */
export default function AboutPage() {
  const { t, i18n } = useTranslation();
  usePageHead('/about');
  const product = site.product;
  const { operator } = site.organization;
  const longDate = (iso: string) => new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`));
  const renamedOn = longDate(site.formerly.until);
  const price = formatPlanPrice(PRO_MONTHLY_PRICE, i18n.language);

  return (
    <PublicPageShell className="max-w-[65ch]" footer>
      <h1 className="font-display text-4xl font-semibold text-heading">{t('aboutPage.title', { product })}</h1>

      <div className="mt-8 space-y-8 text-base leading-7 text-foreground">
        <section>
          <h2 id="short-answer" className="mb-2 font-display text-xl font-semibold text-heading">{t('aboutPage.question', { product })}</h2>
          <p>
            <Trans i18nKey="aboutPage.answer" values={{ product }} components={{ home: <a href={`${site.origin}/`} className={linkClass} /> }} />
          </p>
        </section>
        <section aria-labelledby="not-debateai" className="rounded-2xl border border-brand-tint-border bg-brand-tint p-5 sm:p-6">
          <h2 id="not-debateai" className="scroll-mt-6 font-display text-xl font-semibold text-heading">
            {t('aboutPage.debateAiHeading', { product })}
          </h2>
          <p className="mt-2">
            <Trans
              i18nKey="aboutPage.debateAiAnswer"
              values={{ product }}
              components={{
                tools: <Link to="/tools" className={linkClass} />,
                other: <a href="https://www.debateai.org/" className={linkClass} />,
              }}
            />
          </p>
        </section>
        <section>
          <h2 className="mb-2 font-display text-xl font-semibold text-heading">{t('aboutPage.makerHeading', { product })}</h2>
          <p>
            <Trans
              i18nKey="aboutPage.maker"
              values={{ product, email: site.contactEmail }}
              components={{
                pistack: <a href={operator.publishesAs.url} className={linkClass} />,
                github: <a href={operator.github} className={linkClass} />,
                email: <a href={`mailto:${site.contactEmail}`} className={linkClass} />,
              }}
            />
          </p>
        </section>
        <section>
          <h2 className="mb-2 font-display text-xl font-semibold text-heading">{t('aboutPage.nameHeading')}</h2>
          <p>{t('aboutPage.name', { product, date: renamedOn })}</p>
        </section>
        <section>
          <h2 className="mb-2 font-display text-xl font-semibold text-heading">{t('aboutPage.pricingHeading')}</h2>
          <p>
            <Trans
              i18nKey="aboutPage.pricing"
              values={{ trialDays: TRIAL_DAYS, price }}
              components={{ pricing: <a href="/debateowl-pricing" className={linkClass} /> }}
            />
          </p>
        </section>
        <section>
          <h2 className="mb-2 font-display text-xl font-semibold text-heading">{t('aboutPage.languagesHeading')}</h2>
          <p>{t('aboutPage.languages')}</p>
        </section>
        <section>
          <h2 className="mb-2 font-display text-xl font-semibold text-heading">{t('aboutPage.linksHeading', { product })}</h2>
          <ul className="list-disc space-y-1 pl-6">
            {/* The pricing guide is a static page, not an app route: a plain link loads it from the server. */}
            <li><a href="/debateowl-pricing" className={linkClass}>{t('footer.pricingGuide')}</a></li>
            <li><Link to="/privacy" className={linkClass}>{t('footer.privacy')}</Link></li>
            <li><Link to="/terms" className={linkClass}>{t('footer.terms')}</Link></li>
            <li><Link to="/contact" className={linkClass}>{t('footer.contact')}</Link></li>
            <li><Link to="/press" className={linkClass}>{t('footer.press')}</Link></li>
          </ul>
        </section>
      </div>
    </PublicPageShell>
  );
}
