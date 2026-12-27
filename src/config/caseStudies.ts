import { LA_MILAGROSA, type Project } from "./project";

export type CaseStudyNavigationItem = {
  id: string;
  title: string;
  location: string;
  project: Project;
};

/**
 * Landing-page case studies. Add an entry here to expose another geographic
 * project in the Case Studies menu without changing the navigation component.
 */
export const CASE_STUDIES: CaseStudyNavigationItem[] = [
  {
    id: LA_MILAGROSA.slug,
    title: "Amphibious Territories",
    location: "La Milagrosa, Amazonas, Colombia",
    project: LA_MILAGROSA,
  },
];
