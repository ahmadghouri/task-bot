// The actions a generated workflow uses, fixed to the commit of a release: a tag can be moved, a commit cannot.
// To update: look up the release and its commit on GitHub, change both here and in .github/workflows/ci.yml.
const pin = (name, version, sha) => `${name}@${sha} # ${version}`;

export const CHECKOUT = pin("actions/checkout", "v7.0.1", "3d3c42e5aac5ba805825da76410c181273ba90b1");
export const SETUP_NODE = pin("actions/setup-node", "v7.2.0", "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce");
export const SETUP_PNPM = pin("pnpm/action-setup", "v6.1.1", "73e46992e05b19abd31f2f3c20e0e7370d762115");
export const RUNNER = "ubuntu-24.04";
