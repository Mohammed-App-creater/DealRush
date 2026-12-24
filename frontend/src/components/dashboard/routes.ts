/** Routes owned by other parts of the app, in one place. */
export const routes = {
  browseProjects: "/projects",
  newProject: "/projects/new",
  myProjects: "/projects/mine",
  project: (id: string) => `/projects/${id}`,
  projectProposals: (id: string) => `/projects/${id}/proposals`,
  proposals: "/proposals",
  negotiations: "/negotiations",
  negotiation: (id: string) => `/negotiations/${id}`,
  contracts: "/contracts",
  contract: (id: string) => `/contracts/${id}`,
  freelancer: (id: string) => `/freelancers/${id}`,
};
