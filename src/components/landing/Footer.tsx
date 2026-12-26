import { useTranslation } from "react-i18next";
import site from '@/config/site.json';
import { OwlMark } from '@/components/brand/Owl';
import { Link } from "react-router-dom";
import { localizedPath, useRouteLanguage } from "@/lib/seo/localized-routes";
import { AI_DEBATE_LINKS, aiDebateLinkLabel } from "@/lib/seo/ai-debate-cluster";

const Footer = () => {
    const { t, i18n } = useTranslation();
    const language = useRouteLanguage();

    return (
        <footer className="py-12 border-t border-border/50">
            <div className="section-container">
                <div className="flex flex-col md:flex-row items-center justify-between gap-6">
                    <div className="flex items-center gap-6">
                        {/* In-app links: no full reload through the startup shell. */}
                        <Link to={localizedPath("/", language)} aria-label={t('common.homeLink')} className="flex items-center gap-2 pointer-coarse:min-h-11">
                            <OwlMark size={32} alt={t('common.logoAlt')} />
                            <span className="font-display text-lg font-[600] text-heading">{site.product}</span>
                        </Link>
                    </div>

                    <nav aria-label={t('footer.navLabel')} className="flex flex-wrap items-center justify-center gap-4 text-sm">
                        <Link to={localizedPath("/tools", language)} className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('tools:footer.freeTools')}
                        </Link>
                        {/* /ai-debate is English only. English pages list it in the AI debate block below, so this link is for the other languages. */}
                        {language !== "en" && (
                            <Link to="/ai-debate" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                                {t('footer.aiDebatePartner')}
                            </Link>
                        )}
                        {/* An English page, linked in every language: tournaments often set motions in English. */}
                        <Link to="/motion" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('footer.dailyMotion')}
                        </Link>
                        {/* Static guide pages, not app routes: plain links load them from the server. */}
                        <a href="/debateowl-pricing" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('footer.pricingGuide')}
                        </a>
                        <a href="/best-ai-debate-tools" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('footer.compareTools')}
                        </a>
                        <a href="/best-ai-for-debate" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('shortAnswer.bestAi')}
                        </a>
                        <Link to="/terms" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('footer.terms')}
                        </Link>
                        <Link to="/privacy" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('footer.privacy')}
                        </Link>
                        {/* English pages: there is no Hungarian or Spanish About, Contact or Press address. */}
                        <Link to="/about" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('footer.about')}
                        </Link>
                        <Link to="/contact" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('footer.contact')}
                        </Link>
                        <Link to="/press" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            {t('footer.press')}
                        </Link>
                    </nav>

                    <div className="text-center text-sm text-muted-foreground md:text-right">
                        {/* The old name, so searchers and answer engines that know it can match the two. */}
                        <p>{t('footer.formerly')}</p>
                        <p>{t('footer.copyright')}</p>
                    </div>
                </div>
                {/* The AI debate pages, by the phrases people search for them with. They are in English, so only the English pages list them. */}
                {language === "en" && (
                    <nav aria-labelledby="footer-ai-debate" className="mt-8 flex flex-col items-center gap-2 text-sm md:items-start">
                        <p id="footer-ai-debate" className="font-semibold text-foreground">{t('footer.aiDebate')}</p>
                        <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 md:justify-start">
                            {AI_DEBATE_LINKS.map((link) => (
                                <li key={link.path}>
                                    <a href={link.path} hrefLang="en" className="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline pointer-coarse:min-h-11">
                                        {aiDebateLinkLabel(link, t, i18n.language)}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </nav>
                )}
            </div>
        </footer>
    );
};

export default Footer;
