export type FileCategory =
  | "manifest"
  | "code"
  | "dex"
  | "config"
  | "resource"
  | "native"
  | "asset"
  | "archive"
  | "other";

export type EvidenceBasis = "observation" | "derivation" | "inference";

export interface DetectedFormat {
  kind: string;
  label: string;
  mimeHint?: string;
  isArchive: boolean;
  isAndroidPackage: boolean;
  magicHex: string;
}

export interface ManifestComponent {
  name: string;
  exported?: boolean;
  intentActions: string[];
  intentCategories: string[];
  isLauncher?: boolean;
  permission?: string;
}

export interface ManifestMetaData {
  name: string;
  value: string;
}

export interface ManifestSummary {
  packageName: string | null;
  versionName: string | null;
  versionCode: string | null;
  minSdkVersion: string | null;
  targetSdkVersion: string | null;
  applicationName: string | null;
  debuggable: boolean | null;
  allowBackup: boolean | null;
  usesCleartextTraffic: boolean | null;
  permissions: string[];
  activities: ManifestComponent[];
  launcherActivities: string[];
  services: ManifestComponent[];
  receivers: ManifestComponent[];
  providers: ManifestComponent[];
  metaData: ManifestMetaData[];
  decodedXml: string;
  warnings: string[];
}

export interface DexMethodInfo {
  name: string;
  className: string;
  signature: string;
  isDirect: boolean;
}

export interface DexFieldInfo {
  name: string;
  type: string;
}

export interface DexClassInfo {
  descriptor: string;
  name: string;
  packageName: string;
  superClass: string | null;
  sourceFile: string | null;
  accessFlags: number;
  methods: DexMethodInfo[];
  fields: DexFieldInfo[];
}

export interface DexPackageStat {
  packageName: string;
  classCount: number;
  methodCount: number;
}

export interface DexSummary {
  fileName: string;
  version: string;
  fileSize: number;
  checksum: string;
  stringCount: number;
  typeCount: number;
  protoCount: number;
  fieldCount: number;
  methodCount: number;
  classCount: number;
  packages: DexPackageStat[];
  classes: DexClassInfo[];
  classesTruncated: boolean;
  urls: string[];
  interestingStrings: string[];
  warnings: string[];
}

export interface BinaryHeaderSummary {
  format: string;
  architecture?: string;
  bits?: string;
  endianness?: string;
  entryPoint?: string;
  details: Record<string, string>;
  hexPreview: string;
  extractedStrings: string[];
}

export interface NativeElfSection {
  name: string;
  type: string;
  size: string;
  flags: string;
}

export interface NativeElfSymbol {
  name: string;
  type: string;
  bind: string;
  size: string;
  isJni: boolean;
}

export interface NativeToolInspection {
  toolSummary: string;
  neededLibraries: string[];
  soname: string | null;
  sections: NativeElfSection[];
  symbols: NativeElfSymbol[];
  jniSymbols: string[];
  strings: string[];
  disassemblyPreview: string;
  disassemblyNote: string;
  warnings: string[];
}

export interface FileEntryMeta {
  id: string;
  path: string;
  name: string;
  directory: string;
  extension: string;
  category: FileCategory;
  size: number;
  compressedSize?: number;
  sha256?: string;
  hasTextContent: boolean;
  truncated: boolean;
  lineCount: number;
  detectedKind: string;
  symbols: string[];
  imports: string[];
  urls: string[];
}

export interface FileEntryDetail extends FileEntryMeta {
  content: string;
  binaryHeader?: BinaryHeaderSummary;
  nativeInspection?: NativeToolInspection;
  manifest?: ManifestSummary;
  dexOverview?: Omit<DexSummary, "classes"> & {
    sampleClasses: DexClassInfo[];
  };
}

export interface AnalysisStats {
  totalFiles: number;
  totalBytes: number;
  codeFiles: number;
  resourceFiles: number;
  nativeFiles: number;
  dexFiles: number;
  configFiles: number;
  totalLinesOfCode: number;
  totalDexClasses: number;
  totalDexMethods: number;
  discoveredUrls: number;
}

export interface WorkflowNode {
  id: string;
  stage: number;
  title: string;
  role: string;
  category:
    | "entry"
    | "ui"
    | "logic"
    | "network"
    | "storage"
    | "config"
    | "native"
    | "permission";
  summary: string;
  basis: EvidenceBasis;
  files: string[];
  symbols: string[];
  editableHint: string;
}

export interface WorkflowEdge {
  from: string;
  to: string;
  label: string;
}

export interface WorkflowMap {
  source: "deterministic" | "ai";
  appTitle: string;
  summary: string;
  entryPoint: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  modificationGuide: Array<{
    goal: string;
    targetFiles: string[];
    explanation: string;
  }>;
  limitations: string[];
  generatedAt: string;
}

export interface SessionSummary {
  sessionId: string;
  name: string;
  uploadMode: "archive" | "folder" | "files" | "single";
  primaryFormat: DetectedFormat;
  createdAt: string;
  sha256: string;
  stats: AnalysisStats;
  manifest: Omit<ManifestSummary, "decodedXml"> | null;
  dexSummaries: Array<{
    fileName: string;
    version: string;
    classCount: number;
    methodCount: number;
    stringCount: number;
    packages: DexPackageStat[];
    urls: string[];
  }>;
  discoveredUrls: string[];
  files: FileEntryMeta[];
  workflow: WorkflowMap;
  network: StaticNetworkProfile;
  dynamicCapture: DynamicCaptureReport | null;
  simulator: SimulatorModel;
  clonePlan?: CloneBlueprintAiPlan | null;
  limitations: string[];
}

export interface SimulatorAsset {
  key: string;
  path: string;
  dataUrl: string;
  kind: "icon" | "drawable" | "asset";
}

export interface SimulatorTheme {
  primaryColor: string;
  primaryDarkColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  appIconDataUrl?: string;
}

export interface SimulatorWidget {
  id: string;
  widgetType: "button" | "input" | "text" | "image" | "list" | "switch" | "nav";
  rawTag: string;
  androidId?: string;
  label: string;
  hint?: string;
  onClick?: string;
  sourceFile: string;
  basis: EvidenceBasis;
  codeHandlers: string[];
  linkedFiles: string[];
  networkEndpoints: string[];
  targetScreenId?: string;
  imageDataUrl?: string;
  textColor?: string;
  backgroundColor?: string;
  textSize?: string;
  textBold?: boolean;
  align?: "left" | "center" | "right";
}

export interface SimulatorScreen {
  id: string;
  title: string;
  subtitle: string;
  activityName: string;
  isLauncher: boolean;
  exported?: boolean;
  layoutFile?: string;
  sourceFile?: string;
  basis: EvidenceBasis;
  backgroundColor?: string;
  widgets: SimulatorWidget[];
  lifecycleMethods: string[];
  relatedFiles: string[];
  relatedEndpoints: string[];
  permissionsUsed: string[];
}

export interface SimulatorModel {
  appName: string;
  packageName: string | null;
  kind: "android" | "web" | "generic";
  engineHint?: "native-xml" | "jetpack-compose" | "flutter" | "unity" | "react-native" | "webview" | "generic";
  note: string;
  theme?: SimulatorTheme;
  assets?: SimulatorAsset[];
  webPreviewHtml?: string;
  screens: SimulatorScreen[];
}

export interface NetworkLibraryMatch {
  name: string;
  category: "http" | "websocket" | "grpc" | "graphql" | "sdk";
  description: string;
  evidenceCount: number;
  sources: string[];
}

export interface StaticEndpointItem {
  url: string;
  host: string;
  path: string;
  sourceFile: string;
  sourceKind: "dex" | "code" | "config" | "native" | "manifest";
  methodHint?: string;
}

export interface NetworkDomainStat {
  host: string;
  count: number;
  urls: string[];
}

export interface CallChainFlow {
  id: string;
  title: string;
  uiLayer: string[];
  dataLayer: string[];
  networkLayer: string[];
  endpoints: string[];
  basis: EvidenceBasis;
  explanation: string;
  files: string[];
}

export interface StaticNetworkProfile {
  source: "deterministic" | "ai";
  summary: string;
  libraries: NetworkLibraryMatch[];
  endpoints: StaticEndpointItem[];
  domains: NetworkDomainStat[];
  callChains: CallChainFlow[];
  providersNote: string;
}

export interface DynamicRequestEntry {
  id: string;
  timestamp: string;
  method: string;
  url: string;
  host: string;
  path: string;
  status: number;
  mimeType: string;
  durationMs: number;
  requestSize: number;
  responseSize: number;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestPreview: string;
  responsePreview: string;
}

export interface NetworkReconciliationItem {
  key: string;
  host: string;
  path: string;
  staticMatched: boolean;
  dynamicCount: number;
  methods: string[];
  statuses: number[];
  staticSources: string[];
  exampleUrl: string;
}

export interface DynamicCaptureReport {
  fileName: string;
  format: "har" | "json" | "log";
  totalRequests: number;
  uniqueDomains: string[];
  requests: DynamicRequestEntry[];
  reconciliation: NetworkReconciliationItem[];
  warnings: string[];
  uploadedAt: string;
}

export interface AiSearchMatch {
  path: string;
  lineStart: number;
  lineEnd: number;
  symbol: string;
  basis: EvidenceBasis;
  reason: string;
  howToModify: string;
  snippet: string;
}

export interface AiSearchResult {
  query: string;
  answer: string;
  workflowImpact: string;
  matches: AiSearchMatch[];
  followUpSuggestions: string[];
  limitations: string[];
  model: string;
}

export interface TextSearchResult {
  query: string;
  totalMatches: number;
  hits: Array<{
    path: string;
    line: number;
    preview: string;
    matchType: "content" | "filename" | "dex-class" | "dex-method" | "string";
  }>;
}

export interface GitHubWorkflowRun {
  id: number;
  name: string;
  displayTitle: string;
  status: string;
  conclusion: string | null;
  headBranch: string;
  event: string;
  runNumber: number;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubArtifactItem {
  id: number;
  name: string;
  sizeInBytes: number;
  expired: boolean;
  createdAt: string;
}

export interface GitHubArtifactResult {
  fileName: string;
  rawText: string;
  truncated: boolean;
  availableFiles: string[];
  parsedOk: boolean;
}

export interface GitHubReaExplanation {
  sourceLabel: string;
  summary: string;
  keyFindings: string[];
  workflowOverview: string;
  networkFindings: string[];
  modificationSuggestions: string[];
  limitations: string[];
  model: string;
}

export interface CloneProjectOptions {
  appName: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  minSdk: number;
  targetSdk: number;
  includeLayouts: boolean;
  includeStrings: boolean;
  includeApiStubs: boolean;
  includePermissions: boolean;
}

export interface CloneGeneratedFile {
  path: string;
  language: "kotlin" | "xml" | "gradle" | "markdown" | "properties" | "json";
  content: string;
  description: string;
  sizeBytes: number;
}

export interface CloneBlueprintAiPlan {
  summary: string;
  architectureSteps: string[];
  moduleNotes: Array<{
    module: string;
    purpose: string;
    sourceEvidence: string;
  }>;
  permissionsReview: string[];
  caveats: string[];
  generatedAt: string;
  model: string;
}

export interface CloneProjectPreview {
  options: CloneProjectOptions;
  rootFolderName: string;
  files: CloneGeneratedFile[];
  summary: {
    screenCount: number;
    layoutCount: number;
    stringCount: number;
    endpointCount: number;
    permissionCount: number;
    totalFiles: number;
    totalBytes: number;
  };
  warnings: string[];
  aiPlan: CloneBlueprintAiPlan | null;
}
