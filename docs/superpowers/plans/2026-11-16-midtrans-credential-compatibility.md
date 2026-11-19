# Midtrans Current-Credential Compatibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Main-only real operations; offline coder does not spawn agents.

**Goal:** Support explicit notification SignatureSecretKey and current known client formats without relaxing Sandbox endpoints or financial authority.
**Architecture:** Existing config/transport owns separate API/notification secrets; DTO/presentation share consistent client format. Existing private profile/import/runtime gains a strictly selected sixth field and atomic legacy-profile append. No SQL or dependency changes.
**Tech Stack:** Installed Next16.3.3, TypeScript, Node22.22.1/CJS node:test, reviewed LinuxFDIO.
**Spec:** `docs/superpowers/specs/2026-11-16-midtrans-credential-compatibility-design.md` (approved user shortdesign+sixthfield+temporaryOpenAI scope).

## Global Constraints

- MainOpenAI, explicit user-authorized coder/reviewer `openai/gpt-6.1-sol` ONLY this compatibility work; afterward defaultComboPi. No configuration/provider changes.
- Dirtyinplace main; no commit/push/worktree/reset/stash/cleanup/install/deploy. Original498 historicalmanifest immutable; only declared authorized code/test delta, rest hashpreserved. No SQL/activation/financial/RLS/access-authority edits.
- Workers NEVER read actual.env.local/privateprofile/credentials/authstore/studentassets/vendorbinary or run native/MCP/DB/provider/network/Next/build/browser. Dummyfile/mockedfetch only; Main alone actualoperation. All processes scrubPATH/HOME/nonexistent/XDG and no ambientNode/proxy/providerenv.
- ReadAGENTS and relevant installedNextguides environmentvariables/data-security/routehandlers fully before appimplementation; no newserveractionexports. Oneexclusivewriter, reviewersread-only. No resultfromlaunchACK; no polling.
- Evidence NEW `.superpowers/sdd/2026-11-16-midtrans-credential-compatibility/` (C). Oldsetup root `.superpowers/sdd/2026-11-15-midtrans-sandbox-setup/` (S) retained; workspaceoperationalhelper remains S forfixedrootpath.
- Preserve docs/private/runtime no-ready distinctions and accepted2minor mirror debt. Coreprofile formatvalid !=providerrealm/auth/ownership. No keyregeneration/revocation/fakeMerchant/UUID/fallbacksecret.

## Review Focus

- Valid signature using old ServerKey MUST reject if distinct explicit SignatureSecretKey; full callback stillinquires+durablyrecords ratherthantrustingbody (TaskA).
- Mid-client format accepted syntactically but flags/URLs/WeakSet/token/account boundaries staySandbox; acceptance is not proofrealm (TaskA).
- Explicit legacyequal API/signaturevalues permitted, missingnotificationsecret neverdefaults (TaskA/B).
- Legacy10profile only credentialphase; fullruntime missingSig fails before spawn; no literalundefined reconstruction (TaskB).
- Sixmode atomic profile upgrade/crossmodeunknownattempt mustnotoverwrite realtargetvalues or writeadditionalenv/keys (TaskB).

### Task 1: Application credential boundary and source/mock tests (A)

**Modify only:**
- `src/lib/payments/midtrans-checkout-config.server.ts`: required `signatureSecretKey`, knownclientformats, retain Sandboxserverprefix/flags/UUID/issuedconfig, preserveexactfinancialidentitytuple.
- `src/lib/payments/midtrans-transport.server.ts`: HMAC notification uses signatureSecretKey, API Basic stillserverKey; no request/settlement changes.
- `src/lib/payments/midtrans.server.ts`: interface/default legacy verifier explicitsignaturesecret.
- `src/lib/payments/midtrans-checkout-validation.server.ts`: only ownerDTOclient-format check.
- `src/lib/payments/midtrans-presentation.ts`: only client-format check, retainSandbox redirect/token validation.
- `tests/midtrans-task4-fixtures.cjs`: explicit DISTINCT dummy SignatureSecretKey config; no financialharnessrelaxation.
- `tests/midtrans-adapter-security.test.cjs`: adaptfixture/newsecret and addtestsornewdedicatedtest.
- `tests/midtrans-checkout-application.test.cjs`: directconfigfixture SignatureSecretKey, relevantcallbackregressions only.
- `tests/midtrans-checkout-ui-security.test.cjs`: optional focusedMid-client andsecretDTO regressions only.
- Create `tests/midtrans-2026-credentials.test.cjs` if cleaner fornewbehavior.
- `tests/midtrans-webhook-security.test.cjs`: necessary existing shared-fixture consumer correction ONLY: sign test notifications with explicit signatureSecretKey instead of serverKey; retain all durability/deadline/authority assertions. Added by Main after coder identified this concrete regression.

**Consumes:** approvedspec/currentpublicredacteddocs; current `getMidtransCheckoutConfig(env)`, `verifyMidtransNotificationSignature(config,payload)`, legacy `verifyMidtransNotification(payload, explicitSecret?)` and existingharness.
**Produces:** issuedconfig requiredsignatureSecretKey; applicationcallback usesit onlyforentry; unchanged APIauth/financialidentity; acceptedclientformsconsistent.

- [ ] Freeze exactallowedbeforefiles/hashes and confirm original498 currentlymatches beforeediting; neverread actual.env/private/studentassets. Read relevant Nextguides and complete affectedsource/tests.
- [ ] Write tests with explicitdistinct API/signaturedummy values: newsecret-sign success, server-sign reject/preDB, missing/malformed/newsecretSlot failbeforeHTTP; explicitlegacy-equality success. BothClientformats config/DTO/panel succeedonly withSandboxURLs; flags/forgedconfigs/redirects stillreject. Identity unchanged forsignatureonlychange, secret absent frompublicDTO/logoutputs. Retain authenticatedinquiry/durableACK assertions; update oldfixtures not monetaryexpectations.
- [ ] Run explicitsource/mocked suites under scrubbedenv; save genuineRED (notmodule/importerrors). Example node --test tests/midtrans-2026-credentials.test.cjs tests/midtrans-adapter-security.test.cjs tests/midtrans-checkout-application.test.cjs tests/midtrans-checkout-ui-security.test.cjs; no native suites/globs thatexecuteDB.
- [ ] Minimal implementation onlylistedfiles. NoSigfallback, callerHMACweakening, SQL/state/price/placement change or genericsharedDTO refactor.
- [ ] Rerun samefocused suites GREEN, nodechecksCJS, statictscNoEmit ifappropriate; relatedsource/mockMidtrans suites. Capturefulloutput/exitcodes; preserve old498minusexactdeclaredchanges, all10runtime+2helperhashes unchanged. Stopwrites/reportTaskAmanifest/diff/REDGREEN/limitations.
- [ ] Main independentlyreruns/reviewdiff and separate scopedsource reviewerC/Igate before TaskB (no extra userapprovalneeded; explicitexecutionalreadygranted).

### Task 2: Private profile, explicit six-field importer and runtime env (B)

**Modify only:**
- `scripts/midtrans-sandbox/setup-core.cjs`: newoptionalcredentialfield/requiredruntimeSig, clientsyntax, explicitsignatureConfigured, missingkey-safecheckedreconstruction; no accountSQL/observation/bindinglogicchanges.
- `scripts/midtrans-sandbox/setup-runtime.cjs`: missingoptionalkey-safevalidatedreconstruction only /server-onlySig childenv; preserve mirror/native/start/proxy guards.
- `scripts/midtrans-sandbox/setup-cli.cjs`: sanitizedsignatureConfigured flag only ifneeded, no new broadsourcepaths.
- `scripts/midtrans-sandbox/SETUP.md`: currentcredentialfield, stageclaims, exact6scope, no-prefixproof/permissions/no rotation andsourceomissionsunchanged.
- `tests/midtrans-sandbox-setup.test.cjs`, `tests/midtrans-sandbox-setup-runtime.test.cjs`: parser/childenv/runtimefailclosedtests; no actualsource/nativeprobes.
- S/`main-four-key-transfer.cjs`, S/`four-key-transfer.test.cjs`: add fixed `transfer-with-signature`6scope, default4/5preserved; oneatomiclegacy10append, fullsixmergedvalidation, sharedattempt/noreplay.

**Consumes:** TaskA signature/clientcontract; existing reviewedIO/core/importer methods. API option strict selected6mode: coder must specify exactconsistentname inreport; CLI action fixedabove.
**Produces:** legacy10/new11credentialphase withsignatureConfigured boolean; runtime requiresactualnonblankSig; Main-only explicit6import canatomicupgradeexactlegacy10target withoutchangingotherbytes. No arbitraryfields/actions or endpoint overrides.

- [ ] Freezeallowed8paths and currentTaskAacceptedmanifest. GenuineRED tests legacy10/new11, missingSig runtimeblock before spawn, actualSigprovided requiredformat/slot checks, no undefinedsynth, noPublicSig/inheritedsecrets; update oldnegativeMid-client tests to new format-onlycontract with productionflag/endpointnegative equivalents (don'tdeleteguards).
- [ ] Add genuineRED6import tests SourceSigmissing/empty/duplicate/invalid/multilinecontext rejects prewrite; 6targetemptyorlegacySigabsent only; private11nonblankSig reject; CRLF/LF/noEOFnewlineexactoriginalbytes+singleappendedfield, no doubleappend; shared4/5/6attemptunknown replayblocked, unchangedsourceFD/hashes, no sourceValues/keyhashes/statusleaks.
- [ ] Minimalimplementation per spec;6mode FULLactualSig+Merchantvalidation, no pendingexceptions/dummysecret. Default4/5arecredentialphaseonly, signaturependingexplicit; onlysixmode appendsmissingSig. FixedCLI/source/profilepaths, boolean/fixedscopeoption strict, no arbitrarymapping/aliasfallback.
- [ ] Run explicit4setup suites +Stransfertests under scrubbedenv (proxyfakeephemeral127.0.0.1 onlyifpermitted; Main rerunsanynetworkcase). RetainRED/GREEN, source/mockAppTaskA testsregression/statictsc; no actualkeys/vendor/App/DB.
- [ ] Recordprotectedoriginal498accounting (onlyTaskAdeclaredchanged), currentTaskAunchanged, noSQL/pkg/envchanges; freezeTaskBfinalmanifest/diff and stopwrites/report.
- [ ] Mainreview/independentTaskB and combinedcompatibilitysource acceptance0openC/I; fullprotectedintegrity andrelevantactualtests. Historicalfull104failuresnotassumedgone. RecordappSourcechangedmeansoldpreparedmirrorstale, doNOTrebaseline.

### Main operational continuation (not delegated)

- [ ] Afterallsourcegates, userrealSignaturefieldsourceconfigured; reviewedread-onlypreflightandexplicit6importonceONLYifnopriorpersistedattempt, sanitizedoutput. Source.envunchanged/noenvironmentload; realprofilevalidation/signatureConfigured true/bindingstillblank.
- [ ] Freshgenuine native allMidtrans/activation0observation andprivateinactiveplan, single narrowauthorizednativeINSERT, readonlyreconcilegenuineUUID, atomicbind. Stopunknownoutcome; no replay/activation.
- [ ] PrepareNEWprivateallowlistedmirror andfresh5packageABI/hashchecks, no originalNext; fullprofileboundthenloopbackNext route/malformedtransportchecks, strictproxy andpinnedofficialcloudflared. No actualpayments/settlements/providerownershipclaim.
- [ ] UserpreservesoldSandboxDashboardnotificationURL thenconfiguresactualtemporaryURL. Reportactualcompletedtiers/limits, notfullproduction/browser/lifecycleacceptance. DefaultdelegationComboPi afterward.

## Self-review

Spec mapped Aapp/auth/client/identity and Bprofile/import/runtime; allfiveReviewFocusclasses haveexplicittests. PhysicalSandboxendpoints are environmentguard, notclientprefixproof. Signatureonlyentryauthenticationneverfinancialstate. Legacyprofileappendisinsharedatomicwriter. NoSourceSigactualreadbyworkers. Source/app+privatecompat tasks sequentialbecause commoncontract, no concurrentwriters. No commit steps becauseuserexplicitlyforbids. UseralreadyapproveddesignandOpenAIexecution; no repetitiveplanapprovalprompt.
