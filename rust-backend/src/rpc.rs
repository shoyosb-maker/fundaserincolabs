use rusqlite::Connection;
use serde_json::Value;

use crate::accounts;
use crate::activity_log;
use crate::admin_ops;
use crate::ai_core;
use crate::ai_extra;
use crate::ai_ops;
use crate::analytics;
use crate::agenda;
use crate::api;
use crate::attachments;
use crate::chats;
use crate::content;
use crate::demos;
use crate::email;
use crate::error::{AppError, AppResult};
use crate::login_log;
use crate::meta_ops;
use crate::pipeline;
use crate::portfolio;
use crate::quotes;
use crate::reports;
use crate::settings::{env_flag, raw_settings};
use crate::state::AppState;
use crate::states;
use crate::user_admin;
use crate::users::{PublicUser, can_access_all, can_access_any, has_perm};
use crate::webhooks;

pub const IMPLEMENTED: [&str; 144] = [
    "bootstrap",
    "accountsList",
    "assignableUsers",
    "accountDetail",
    "clientsRepo",
    "clientAssign",
    "clientGestion",
    "clientsHistory",
    "createAccount",
    "updateAccount",
    "deleteAccount",
    "saveAccountComment",
    "deleteAccountComment",
    "updateAccountOwner",
    "saveAccountAddress",
    "deleteAccountAddress",
    "quotesData",
    "quoteDetail",
    "createQuote",
    "addQuoteItem",
    "saveQuote",
    "quoteDraft",
    "deleteQuote",
    "sendQuote",
    "pipelineData",
    "saveDeal",
    "moveDeal",
    "clientPipelineData",
    "clientPipelineMove",
    "emailConfig",
    "emailSaveConfig",
    "emailData",
    "emailDraft",
    "emailTest",
    "emailSend",
    "inboxData",
    "saveDraft",
    "sendDraft",
    "discardDraft",
    "approveAllDrafts",
    "processEmailQueue",
    "emailTemplatesData",
    "saveEmailTemplate",
    "emailEventsData",
    "agendaData",
    "saveMeeting",
    "deleteMeeting",
    "accountMeetings",
    "salaConfigData",
    "saveSalaConfig",
    "salaData",
    "salasAbiertas",
    "salaEstado",
    "iniciarSala",
    "terminarSala",
    "invitarExterno",
    "invitablesReunion",
    "invitarColaborador",
    "admitirInvitado",
    "expulsarParticipante",
    "registrarAsistencia",
    "probarSala",
    "projectsData",
    "saveProject",
    "deleteProject",
    "libraryData",
    "saveLibraryItem",
    "deleteLibraryItem",
    "demosData",
    "usersData",
    "loginLogData",
    "activityLogData",
    "activityTrack",
    "createUser",
    "updateUser",
    "deleteUser",
    "resetUserPassword",
    "saveRole",
    "resetRole",
    "provisionalPassword",
    "changePassword",
    "saveUserAvatar",
    "userTheme",
    "saveUserTheme",
    "settingsData",
    "saveSettings",
    "clearData",
    "setOperationMode",
    "demoData",
    "setAccountsDemo",
    "auditData",
    "statesData",
    "saveState",
    "createAttachment",
    "deleteAttachment",
    "attachmentsFor",
    "legalDocsData",
    "uploadLegalDoc",
    "deleteLegalDoc",
    "chatsWebhookInfo",
    "chatArchive",
    "chatDelete",
    "chatDeleteMessage",
    "notificacionesData",
    "webhookInfo",
    "webhookSelfTest",
    "clearWebhookEvents",
    "reportsData",
    "csvTemplate",
    "csvPreview",
    "csvCommit",
    "convertProspect",
    "loseProspect",
    "analyticsData",
    "citySales",
    "saveUserQuotas",
    "realDashboardData",
    "realTeamData",
    "realMemberProfile",
    "realAudienceData",
    "realGlobalSearch",
    "aiPriorityPanel",
    "aiSaveScoring",
    "aiUsageData",
    "aiSaveLimit",
    "aiMarketStudyData",
    "aiTest",
    "aiClientSummary",
    "aiDailyBrief",
    "aiExtractDocument",
    "aiMarketStudyRun",
    "aiConfig",
    "aiSaveConfig",
    "metaData",
    "metaSaveConfig",
    "metaSendTemplate",
    "metaSaveTemplate",
    "metaLeadConvert",
    "metaTestConnection",
    "waEmbeddedSignup",
    "deliverChatMessage",
    "aiAgent",
    "academiaChat",
    "transcribeBuffer",
];

pub fn is_implemented(method: &str) -> bool {
    IMPLEMENTED.contains(&method)
}

pub fn is_super_method(method: &str) -> bool {
    matches!(
        method,
        "usersData" | "loginLogData" | "activityLogData" | "createUser" | "updateUser" | "deleteUser" | "resetUserPassword" | "saveRole" | "resetRole"
            | "provisionalPassword"
    )
}

pub fn allowed(user: &PublicUser, method: &str) -> bool {
    match method {
        "bootstrap" | "accountsList" => true,
        "assignableUsers" => can_access_any(user, &["account", "analytics", "clients"]),
        "accountDetail" => has_perm(user, "account"),
        "clientsRepo" => has_perm(user, "clients"),
        "clientAssign" => can_access_all(user, &["clients", "assign"]),
        "clientGestion" => can_access_all(user, &["clients", "edit"]),
        "clientsHistory" => has_perm(user, "clients"),
        "createAccount" => can_access_all(user, &["account", "edit"]),
        "updateAccount" => can_access_all(user, &["clients", "edit"]),
        "deleteAccount" => can_access_all(user, &["clients", "delete"]),
        "updateAccountOwner" => can_access_all(user, &["account", "assign"]),
        "saveAccountAddress" => can_access_all(user, &["account", "edit"]),
        "deleteAccountAddress" => can_access_all(user, &["account", "delete"]),
        "saveAccountComment" => can_access_all(user, &["clients", "edit"]),
        "deleteAccountComment" => can_access_all(user, &["clients", "delete"]),
        "quotesData" | "quoteDetail" => has_perm(user, "quotes"),
        "createQuote" | "addQuoteItem" | "saveQuote" | "quoteDraft" | "sendQuote" => can_access_all(user, &["quotes", "edit"]),
        "deleteQuote" => can_access_all(user, &["quotes", "delete"]),
        // Node no tiene pipelineData en METHOD_RULES: cualquier sesión autenticada puede leerlo.
        "pipelineData" => true,
        "clientPipelineData" => has_perm(user, "pipeline"),
        "saveDeal" | "moveDeal" | "clientPipelineMove" => can_access_all(user, &["pipeline", "edit"]),
        "emailData" | "emailConfig" | "emailTest" => can_access_any(user, &["email", "settings"]),
        "emailSaveConfig" => can_access_any(user, &["email", "edit"]),
        "emailSend" | "emailDraft" => has_perm(user, "email"),
        "inboxData" => has_perm(user, "inbox"),
        "saveDraft" | "discardDraft" => can_access_all(user, &["inbox", "edit"]),
        "sendDraft" | "approveAllDrafts" | "processEmailQueue" => can_access_all(user, &["inbox", "email"]),
        "emailTemplatesData" | "emailEventsData" => can_access_any(user, &["settings", "integrations"]),
        "saveEmailTemplate" => can_access_any(user, &["settings", "integrations", "edit"]),
        "agendaData" | "deleteMeeting" => has_perm(user, "agenda"),
        "saveMeeting" => can_access_all(user, &["agenda", "edit"]),
        "accountMeetings" => can_access_any(user, &["account", "agenda"]),
        "salaConfigData" | "saveSalaConfig" => has_perm(user, "settings"),
        "salaData" | "salaEstado" | "iniciarSala" | "terminarSala" | "invitarExterno"
        | "invitablesReunion" | "invitarColaborador" | "admitirInvitado" | "expulsarParticipante"
        | "registrarAsistencia" => can_access_any(user, &["sala", "agenda"]),
        "salasAbiertas" => has_perm(user, "sala"),
        "probarSala" => has_perm(user, "settings"),
        "projectsData" | "deleteProject" => has_perm(user, "projects"),
        "saveProject" => can_access_all(user, &["projects", "edit"]),
        "libraryData" | "deleteLibraryItem" | "academiaChat" => has_perm(user, "library"),
        "saveLibraryItem" => can_access_all(user, &["library", "edit"]),
        "demosData" => has_perm(user, "demos"),
        "usersData" | "loginLogData" | "activityLogData" | "createUser" | "updateUser" | "deleteUser" | "resetUserPassword" | "saveRole" | "resetRole"
        | "provisionalPassword" => user.is_super,
        "activityTrack" => true,
        "changePassword" | "saveUserAvatar" | "userTheme" | "saveUserTheme" => true,
        "settingsData" => can_access_any(user, &["settings", "integrations"]),
        "saveSettings" => can_access_all(user, &["settings", "edit"]),
        "clearData" | "setOperationMode" => has_perm(user, "data"),
        "demoData" => has_perm(user, "settings"),
        "setAccountsDemo" => can_access_all(user, &["settings", "edit"]),
        "auditData" => can_access_any(user, &["settings", "reports"]),
        "statesData" | "saveState" => true,
        "createAttachment" | "deleteAttachment" | "attachmentsFor" => true,
        "legalDocsData" | "uploadLegalDoc" | "deleteLegalDoc" => has_perm(user, "legal"),
        "chatsWebhookInfo" => has_perm(user, "chats"),
        "notificacionesData" => can_access_any(user, &["chats", "dashboard", "sala"]),
        "chatArchive" => can_access_all(user, &["chats", "edit"]),
        "chatDelete" | "chatDeleteMessage" => can_access_all(user, &["chats", "delete"]),
        "webhookInfo" | "webhookSelfTest" | "clearWebhookEvents" => can_access_any(user, &["integrations", "settings"]),
        "reportsData" => can_access_any(user, &["reports", "analytics"]),
        "csvTemplate" | "csvPreview" => has_perm(user, "imports"),
        "csvCommit" => can_access_all(user, &["imports", "edit"]),
        "convertProspect" | "loseProspect" => can_access_all(user, &["pipeline", "edit"]),
        "analyticsData" | "citySales" | "realTeamData" | "realMemberProfile" => has_perm(user, "analytics"),
        "saveUserQuotas" => can_access_all(user, &["analytics", "edit"]),
        "realDashboardData" => has_perm(user, "dashboard"),
        "realAudienceData" => can_access_any(user, &["account", "clients", "chats"]),
        "realGlobalSearch" => true,
        "aiPriorityPanel" => can_access_any(user, &["ia", "analytics", "pipeline"]),
        "aiSaveScoring" => can_access_any(user, &["ia", "edit"]),
        "aiUsageData" => can_access_any(user, &["ia", "settings", "analytics"]),
        "aiSaveLimit" => can_access_any(user, &["ia", "settings", "edit"]),
        "aiMarketStudyData" => can_access_any(user, &["ia", "analytics"]),
        "aiTest" | "aiExtractDocument" | "aiMarketStudyRun" | "aiConfig" | "aiSaveConfig" | "aiAgent" | "transcribeBuffer" => has_perm(user, "ia"),
        "aiClientSummary" => can_access_any(user, &["ia", "account", "analytics"]),
        "aiDailyBrief" => can_access_any(user, &["ia", "analytics", "dashboard"]),
        "metaData" => can_access_any(user, &["integrations", "chats", "pipeline"]),
        "metaSaveConfig" | "metaSaveTemplate" => can_access_any(user, &["integrations", "settings", "edit"]),
        "metaSendTemplate" | "deliverChatMessage" => can_access_all(user, &["chats", "edit"]),
        "metaLeadConvert" => can_access_all(user, &["pipeline", "edit"]),
        "metaTestConnection" | "waEmbeddedSignup" => can_access_any(user, &["integrations", "settings"]),
        _ => false,
    }
}

fn flag_of(conn: &Connection) -> i64 {
    env_flag(&raw_settings(conn))
}

pub async fn dispatch(state: &AppState, method: &str, payload: &Value, user: &PublicUser, ip: &str, ua: &str) -> AppResult<Value> {
    if method == "bootstrap" {
        return Ok(api::bootstrap(state, user));
    }
    match method {
        "sendQuote" => {
            let flag = state.db.with_conn_app(|conn| Ok(flag_of(conn)))?;
            return quotes::send_quote(state, payload, Some(user), flag).await;
        }
        "emailSend" => return email::email_send(state, payload).await,
        "emailTest" => return email::email_test(state, payload).await,
        "sendDraft" => return email::send_draft(state, payload).await,
        "processEmailQueue" => return email::process_email_queue(state).await,
        "deleteMeeting" | "salaData" | "iniciarSala" | "terminarSala" | "salaEstado"
        | "admitirInvitado" | "expulsarParticipante" => {
            let flag = state.db.with_conn_app(|conn| Ok(flag_of(conn)))?;
            return match method {
                "deleteMeeting" => agenda::delete_meeting(state, payload, Some(user), flag).await,
                "salaData" => agenda::sala_data(state, payload, Some(user), flag).await,
                "iniciarSala" => agenda::iniciar_sala(state, payload, Some(user), flag).await,
                "terminarSala" => agenda::terminar_sala(state, payload, Some(user), flag).await,
                "salaEstado" => agenda::sala_estado(state, payload, Some(user), flag).await,
                "admitirInvitado" => agenda::admitir_invitado(state, payload, Some(user), flag).await,
                "expulsarParticipante" => agenda::expulsar_participante(state, payload, Some(user), flag).await,
                _ => unreachable!(),
            };
        }
        "probarSala" => return agenda::probar_sala(state).await,
        "aiAgent" | "academiaChat" | "transcribeBuffer" => {
            let name = method.to_string();
            return state.db.with_conn_app(|conn| {
                tokio::task::block_in_place(|| {
                    let handle = tokio::runtime::Handle::current();
                    match name.as_str() {
                        "aiAgent" => { let root = state.config.root_dir.clone(); handle.block_on(ai_extra::agent(conn, payload, Some(user), &root)) },
                        "academiaChat" => handle.block_on(ai_extra::academia_chat(conn, payload, Some(user))),
                        "transcribeBuffer" => handle.block_on(ai_extra::transcribe_buffer(conn, payload)),
                        _ => unreachable!(),
                    }
                })
            });
        }
        "metaSendTemplate" | "metaTestConnection" | "waEmbeddedSignup" | "deliverChatMessage" => {
            let name = method.to_string();
            return state.db.with_conn_app(|conn| {
                tokio::task::block_in_place(|| {
                    let handle = tokio::runtime::Handle::current();
                    match name.as_str() {
                        "metaSendTemplate" => handle.block_on(meta_ops::send_template(conn, payload, Some(user))),
                        "metaTestConnection" => handle.block_on(meta_ops::test_connection(conn, payload)),
                        "waEmbeddedSignup" => handle.block_on(meta_ops::embedded_signup(conn, payload, Some(user))),
                        "deliverChatMessage" => handle.block_on(meta_ops::deliver_chat_message(conn, payload)),
                        _ => unreachable!(),
                    }
                })
            });
        }
        "aiTest" | "aiClientSummary" | "aiDailyBrief" | "aiExtractDocument" | "aiMarketStudyRun" => {
            let flag = state.db.with_conn_app(|conn| Ok(flag_of(conn)))?;
            let method_name = method.to_string();
            return state.db.with_conn_app(|conn| {
                tokio::task::block_in_place(|| {
                    let handle = tokio::runtime::Handle::current();
                    match method_name.as_str() {
                        "aiTest" => handle.block_on(ai_core::ai_test(conn, payload)),
                        "aiClientSummary" => handle.block_on(ai_core::client_summary(conn, payload, Some(user))),
                        "aiDailyBrief" => handle.block_on(ai_core::daily_brief(conn, Some(user))),
                        "aiExtractDocument" => handle.block_on(ai_core::extract_with_audit(conn, payload, Some(user))),
                        "aiMarketStudyRun" => handle.block_on(ai_core::market_study_run(conn, Some(user), flag == 1)),
                        _ => unreachable!(),
                    }
                })
            });
        }
        _ => {}
    }
    state.db.with_conn_app(|conn| {
        let flag = flag_of(conn);
        let actor = Some(user);
        match method {
            "accountsList" => accounts::accounts_list(conn, actor, flag),
            "assignableUsers" => portfolio::assignable_users_json(conn),
            "accountDetail" => accounts::account_detail(conn, payload, actor, flag),
            "clientsRepo" => accounts::clients_repo(conn, actor, flag),
            "clientAssign" => portfolio::client_assign(conn, payload, actor, flag),
            "clientGestion" => portfolio::client_gestion(conn, payload, actor, flag),
            "clientsHistory" => portfolio::clients_history(conn, payload),
            "createAccount" => accounts::create_account(conn, payload, actor, flag),
            "updateAccount" => accounts::update_account(conn, payload, actor, flag),
            "deleteAccount" => accounts::delete_account(conn, payload, actor, flag),
            "updateAccountOwner" => portfolio::update_account_owner(conn, payload, actor, flag),
            "saveAccountAddress" => accounts::save_account_address(conn, payload, actor, flag),
            "deleteAccountAddress" => accounts::delete_account_address(conn, payload, actor, flag),
            "saveAccountComment" => accounts::save_account_comment(conn, payload, actor, flag),
            "deleteAccountComment" => accounts::delete_account_comment(conn, payload, actor, flag),
            "quotesData" => quotes::quotes_data(conn, actor, flag),
            "quoteDetail" => quotes::quote_detail(conn, payload, actor, flag),
            "createQuote" => quotes::create_quote(conn, payload, actor, flag),
            "addQuoteItem" => quotes::add_quote_item(conn, payload, actor, flag),
            "saveQuote" => quotes::save_quote(conn, payload, actor, flag),
            "quoteDraft" => quotes::quote_draft(conn, payload, actor, flag),
            "deleteQuote" => quotes::delete_quote(conn, payload, actor, flag),
            "pipelineData" => pipeline::pipeline_data(conn, &state.config.root_dir, actor, flag),
            "saveDeal" => pipeline::save_deal(conn, payload, actor, &state.config.root_dir),
            "moveDeal" => pipeline::move_deal(conn, payload, actor, &state.config.root_dir),
            "clientPipelineData" => pipeline::client_pipeline_data(conn, payload, actor, flag),
            "clientPipelineMove" => pipeline::client_pipeline_move(conn, payload, actor, flag),
            "emailConfig" => email::email_settings_view(conn),
            "emailSaveConfig" => email::email_save_config(conn, payload),
            "emailData" => email::email_data(conn),
            "emailDraft" => email::email_draft(conn, payload, &state.config.files_dir),
            "inboxData" => email::inbox_data(conn),
            "saveDraft" => email::save_draft(conn, payload),
            "discardDraft" => email::discard_draft(conn, payload),
            "approveAllDrafts" => email::approve_all_drafts(conn),
            "emailTemplatesData" => email::email_templates_data(conn),
            "saveEmailTemplate" => email::save_email_template(conn, payload, actor),
            "emailEventsData" => email::email_events_data(conn, payload),
            "agendaData" => agenda::agenda_data(conn, payload, actor, flag),
            "saveMeeting" => agenda::save_meeting(conn, payload, actor, flag),
            "accountMeetings" => agenda::account_meetings(conn, payload, actor, flag),
            "salaConfigData" => agenda::sala_config_data(conn),
            "saveSalaConfig" => agenda::save_sala_config(conn, payload),
            "salasAbiertas" => agenda::salas_abiertas(conn, actor, flag),
            "invitarExterno" => agenda::invitar_externo(conn, payload, actor, flag),
            "invitablesReunion" => agenda::invitables_reunion(conn, payload, actor, flag),
            "invitarColaborador" => agenda::invitar_colaborador(conn, payload, actor, flag),
            "registrarAsistencia" => agenda::registrar_asistencia(conn, payload, actor, flag),
            "projectsData" => content::projects_data(conn, actor, flag),
            "saveProject" => content::save_project(conn, payload, actor, flag),
            "deleteProject" => content::delete_project(conn, payload, actor, flag),
            "libraryData" => content::library_data(conn, actor, flag),
            "saveLibraryItem" => content::save_library_item(conn, payload, actor, flag),
            "deleteLibraryItem" => content::delete_library_item(conn, payload, actor, flag),
            "demosData" => demos::catalog_data(conn, actor),
            "usersData" => user_admin::users_data(conn, user),
            "loginLogData" => login_log::login_log_data(conn, payload),
            "activityLogData" => activity_log::activity_log_data(conn, payload),
            "activityTrack" => activity_log::track(conn, payload, user, ip, ua),
            "createUser" => user_admin::create_user(conn, &state.config.db_path, payload),
            "updateUser" => user_admin::update_user(conn, payload, user),
            "deleteUser" => user_admin::delete_user(conn, payload, user),
            "resetUserPassword" => user_admin::reset_user_password(conn, &state.config.db_path, payload),
            "saveRole" => user_admin::save_role(conn, payload, user),
            "resetRole" => user_admin::reset_role(conn, payload, user),
            "provisionalPassword" => user_admin::provisional_password(conn, &state.config.db_path, payload),
            "changePassword" => user_admin::change_password(conn, payload, user),
            "saveUserAvatar" => user_admin::save_user_avatar(conn, payload, user),
            "userTheme" => Ok(user_admin::user_theme(user)),
            "saveUserTheme" => user_admin::save_user_theme(conn, payload, user),
            "settingsData" => admin_ops::settings_data(conn),
            "saveSettings" => admin_ops::save_settings(conn, payload),
            "clearData" => admin_ops::clear_data(conn),
            "setOperationMode" => admin_ops::set_operation_mode(conn, payload),
            "demoData" => admin_ops::demo_data(conn),
            "setAccountsDemo" => admin_ops::set_accounts_demo(conn, payload),
            "auditData" => admin_ops::audit_data(conn, payload),
            "statesData" => states::states_data(conn, user, flag),
            "saveState" => states::save_state(conn, payload, user, flag),
            "createAttachment" => attachments::create_attachment(conn, &state.config.files_dir, payload),
            "deleteAttachment" => attachments::delete_attachment(conn, &state.config.files_dir, payload),
            "attachmentsFor" => attachments::attachments_for(conn, payload),
            "legalDocsData" => attachments::legal_documents(conn),
            "uploadLegalDoc" => {
                let uploader = if user.nombre.trim().is_empty() { user.usuario.as_str() } else { user.nombre.as_str() };
                attachments::create_legal_document(conn, &state.config.files_dir, payload, uploader)
            }
            "deleteLegalDoc" => attachments::delete_legal_document(conn, &state.config.files_dir, payload),
            "chatsWebhookInfo" => chats::chats_webhook_info(conn),
            "chatArchive" => chats::chat_archive(conn, payload),
            "chatDelete" => chats::chat_delete(conn, payload),
            "chatDeleteMessage" => chats::chat_delete_message(conn, payload),
            "notificacionesData" => chats::notificaciones_data(conn, payload, &user.rol),
            "webhookInfo" => webhooks::webhook_info(conn),
            "webhookSelfTest" => webhooks::webhook_self_test(conn),
            "clearWebhookEvents" => webhooks::clear_webhook_events(conn),
            "reportsData" => reports::reports_data(conn, payload, actor, flag),
            "csvTemplate" => reports::csv_template(payload),
            "csvPreview" => reports::csv_preview(conn, payload, flag),
            "csvCommit" => reports::csv_commit(conn, payload, actor, flag, &state.config.root_dir),
            "convertProspect" => pipeline::convert_prospect(conn, payload, actor, &state.config.root_dir),
            "loseProspect" => pipeline::lose_prospect(conn, payload, actor, &state.config.root_dir),
            "analyticsData" => analytics::analytics_data(conn, actor, flag, &state.config.root_dir),
            "citySales" => analytics::city_sales(conn, actor, flag, &state.config.root_dir),
            "saveUserQuotas" => analytics::save_user_quotas(conn, payload),
            "realDashboardData" => analytics::real_dashboard_data(conn, actor, flag, &state.config.root_dir),
            "realTeamData" => analytics::real_team(conn, actor, flag, &state.config.root_dir),
            "realMemberProfile" => analytics::real_member_profile(conn, payload, actor, flag, &state.config.root_dir),
            "realAudienceData" => analytics::real_audience_data(conn, actor, flag),
            "realGlobalSearch" => match actor {
                Some(user) => analytics::real_global_search(conn, payload, user, flag),
                None => Err(AppError::internal("Sesión no válida")),
            },
            "aiPriorityPanel" => ai_ops::priority_panel(conn, payload),
            "aiSaveScoring" => ai_ops::save_scoring_with_audit(conn, payload, actor),
            "aiUsageData" => ai_ops::usage_data(conn),
            "aiSaveLimit" => ai_ops::save_limit(conn, payload, actor),
            "aiMarketStudyData" => ai_ops::market_study_data(conn),
            "aiConfig" => Ok(ai_core::config_view(conn)),
            "aiSaveConfig" => ai_core::save_config(conn, payload),
            "metaData" => meta_ops::meta_data(conn),
            "metaSaveConfig" => meta_ops::save_config(conn, payload, actor),
            "metaSaveTemplate" => meta_ops::save_template(conn, payload, actor),
            "metaLeadConvert" => meta_ops::lead_convert(conn, payload, actor, &state.config.root_dir),
            _ => Err(AppError::bad(format!("Método no disponible: {method}"))),
        }
    })
}
