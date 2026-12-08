export interface ICasingIR {
    csgSize: string;
    csgType: string;
    csgDepth: number;
    csgRemarks?: string | null;
    /** Set on a completion liner: this text replaces the usual "size Liner @ depth" callout. */
    linerCallout?: LinerCallout;
}

export interface LinerCallout {
    readonly text: string;
    /** The entered liner footage; null when none was given. */
    readonly lengthFt: number | null;
}