// The disconnected atom inside the recursive query probes the entire RDKit
// target. In the alkane case it is any non-H atom other than neutral,
// acyclic CX4 (";" has lower precedence than ",").
const alkaneExclusion = "[!#1;!C,!X4,!+0,R]";
const halogens = "[F,Cl,Br,I]";

export const chQueries = {
  alkane: { carbon: `CX4;+0;R0;!$([CX4].${alkaneExclusion})`, exclude: alkaneExclusion },
  noHalogens: { carbon: `CX4;+0;z0;!$([CX4].${halogens})`, exclude: halogens },
};
