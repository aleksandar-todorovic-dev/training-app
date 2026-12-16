import { siteDataSteps } from "../../data/publicInfo";
import { useTranslation } from "../../i18n/useTranslation";

export default function LocalDataGuide() {
  const { t } = useTranslation();
  return (
    <details className="text-sm leading-6 text-[#AAB2BA]">
      <summary className="min-h-11 cursor-pointer py-2.5 font-semibold text-[#D6DBD6]">
        {t("How to remove all local site data")}
      </summary>
      <p className="break-all font-medium text-[#F1F4ED]">{globalThis.location?.origin}</p>
      {siteDataSteps.map(step => <p className="mt-2" key={step}>{t(step)}</p>)}
    </details>
  );
}
