// Armazenamento seguro de sessão e chaves locais (Opção C) no macOS Keychain via Security.framework (FFI direto).
// Nenhuma credencial ou chave criptográfica é gravada em disco em texto puro, nem passada por argumentos de linha de comando.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EstadoChaveCofre {
    Presente,
    Ausente,
    TemporariamenteIndisponivel,
    ErroCofre,
}

impl EstadoChaveCofre {
    pub fn as_str(&self) -> &'static str {
        match self {
            EstadoChaveCofre::Presente => "presente",
            EstadoChaveCofre::Ausente => "ausente",
            EstadoChaveCofre::TemporariamenteIndisponivel => "temporariamente_indisponivel",
            EstadoChaveCofre::ErroCofre => "erro_cofre",
        }
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use super::EstadoChaveCofre;
    use std::ffi::{c_void, CString};
    use std::ptr;

    type CFTypeRef = *const c_void;
    type CFStringRef = *const c_void;
    type CFDataRef = *const c_void;
    type CFDictionaryRef = *const c_void;
    type CFMutableDictionaryRef = *mut c_void;
    type CFAllocatorRef = *const c_void;
    type CFIndex = isize;
    type OSStatus = i32;

    const ERR_SEC_SUCCESS: OSStatus = 0;
    const ERR_SEC_ITEM_NOT_FOUND: OSStatus = -25300;
    const ERR_SEC_DUPLICATE_ITEM: OSStatus = -25299;
    const ERR_SEC_INTERACTION_NOT_ALLOWED: OSStatus = -25308;
    const ERR_SEC_AUTH_FAILED: OSStatus = -25293;
    const K_CF_STRING_ENCODING_UTF8: u32 = 0x0800_0100;

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFAllocatorDefault: CFAllocatorRef;
        static kCFBooleanTrue: CFTypeRef;
        static kCFTypeDictionaryKeyCallBacks: c_void;
        static kCFTypeDictionaryValueCallBacks: c_void;

        fn CFStringCreateWithCString(
            alloc: CFAllocatorRef,
            c_str: *const i8,
            encoding: u32,
        ) -> CFStringRef;
        fn CFDataCreate(alloc: CFAllocatorRef, bytes: *const u8, length: CFIndex) -> CFDataRef;
        fn CFDataGetLength(the_data: CFDataRef) -> CFIndex;
        fn CFDataGetBytePtr(the_data: CFDataRef) -> *const u8;
        fn CFDictionaryCreateMutable(
            alloc: CFAllocatorRef,
            capacity: CFIndex,
            key_callbacks: *const c_void,
            value_callbacks: *const c_void,
        ) -> CFMutableDictionaryRef;
        fn CFDictionarySetValue(
            the_dict: CFMutableDictionaryRef,
            key: CFTypeRef,
            value: CFTypeRef,
        );
        fn CFRelease(cf: CFTypeRef);
    }

    #[link(name = "Security", kind = "framework")]
    extern "C" {
        static kSecClass: CFStringRef;
        static kSecClassGenericPassword: CFStringRef;
        static kSecAttrService: CFStringRef;
        static kSecAttrAccount: CFStringRef;
        static kSecAttrAccessible: CFStringRef;
        static kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly: CFStringRef;
        static kSecValueData: CFStringRef;
        static kSecReturnData: CFStringRef;
        static kSecMatchLimit: CFStringRef;
        static kSecMatchLimitOne: CFStringRef;

        fn SecItemAdd(attributes: CFDictionaryRef, result: *mut CFTypeRef) -> OSStatus;
        fn SecItemCopyMatching(query: CFDictionaryRef, result: *mut CFTypeRef) -> OSStatus;
        fn SecItemUpdate(
            query: CFDictionaryRef,
            attributes_to_update: CFDictionaryRef,
        ) -> OSStatus;
        fn SecItemDelete(query: CFDictionaryRef) -> OSStatus;
    }

    struct CfGuard(CFTypeRef);
    impl Drop for CfGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CFRelease(self.0) };
            }
        }
    }

    fn cf_string(s: &str) -> Result<CfGuard, String> {
        let c = CString::new(s).map_err(|_| "string invalida para Keychain".to_string())?;
        let r = unsafe { CFStringCreateWithCString(kCFAllocatorDefault, c.as_ptr(), K_CF_STRING_ENCODING_UTF8) };
        if r.is_null() {
            return Err("falha ao alocar CFString".into());
        }
        Ok(CfGuard(r))
    }

    fn cf_data(bytes: &[u8]) -> Result<CfGuard, String> {
        let r = unsafe { CFDataCreate(kCFAllocatorDefault, bytes.as_ptr(), bytes.len() as CFIndex) };
        if r.is_null() {
            return Err("falha ao alocar CFData".into());
        }
        Ok(CfGuard(r))
    }

    fn base_query(service: &str, account: &str) -> Result<(CfGuard, CfGuard, CfGuard), String> {
        let svc = cf_string(service)?;
        let acc = cf_string(account)?;
        let dict = unsafe {
            CFDictionaryCreateMutable(
                kCFAllocatorDefault,
                0,
                &kCFTypeDictionaryKeyCallBacks,
                &kCFTypeDictionaryValueCallBacks,
            )
        };
        if dict.is_null() {
            return Err("falha ao alocar dicionario Keychain".into());
        }
        unsafe {
            CFDictionarySetValue(dict, kSecClass, kSecClassGenericPassword);
            CFDictionarySetValue(dict, kSecAttrService, svc.0);
            CFDictionarySetValue(dict, kSecAttrAccount, acc.0);
        }
        Ok((CfGuard(dict as CFTypeRef), svc, acc))
    }

    pub fn disponivel(service: &str) -> bool {
        // Verifica acesso ao Keychain consultando um item de sondagem inexistente (não grava nada).
        match ler_bytes(service, "__dito_probe__") {
            Ok(_) => true,
            Err(_) => false,
        }
    }

    pub fn salvar_bytes(service: &str, account: &str, bytes: &[u8]) -> Result<(), String> {
        let (query, _svc, _acc) = base_query(service, account)?;
        let data = cf_data(bytes)?;

        let add_dict = unsafe {
            CFDictionaryCreateMutable(
                kCFAllocatorDefault,
                0,
                &kCFTypeDictionaryKeyCallBacks,
                &kCFTypeDictionaryValueCallBacks,
            )
        };
        if add_dict.is_null() {
            return Err("falha ao preparar item do Keychain".into());
        }
        let add_guard = CfGuard(add_dict as CFTypeRef);
        let svc2 = cf_string(service)?;
        let acc2 = cf_string(account)?;
        unsafe {
            CFDictionarySetValue(add_dict, kSecClass, kSecClassGenericPassword);
            CFDictionarySetValue(add_dict, kSecAttrService, svc2.0);
            CFDictionarySetValue(add_dict, kSecAttrAccount, acc2.0);
            CFDictionarySetValue(
                add_dict,
                kSecAttrAccessible,
                kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            );
            CFDictionarySetValue(add_dict, kSecValueData, data.0);
        }

        let status = unsafe { SecItemAdd(add_guard.0 as CFDictionaryRef, ptr::null_mut()) };
        if status == ERR_SEC_SUCCESS {
            return Ok(());
        }
        if status == ERR_SEC_DUPLICATE_ITEM {
            let upd = unsafe {
                CFDictionaryCreateMutable(
                    kCFAllocatorDefault,
                    0,
                    &kCFTypeDictionaryKeyCallBacks,
                    &kCFTypeDictionaryValueCallBacks,
                )
            };
            if upd.is_null() {
                return Err("falha ao preparar atualizacao do Keychain".into());
            }
            let upd_guard = CfGuard(upd as CFTypeRef);
            unsafe {
                CFDictionarySetValue(upd, kSecValueData, data.0);
                CFDictionarySetValue(
                    upd,
                    kSecAttrAccessible,
                    kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
                );
            }
            let st_upd = unsafe {
                SecItemUpdate(query.0 as CFDictionaryRef, upd_guard.0 as CFDictionaryRef)
            };
            if st_upd == ERR_SEC_SUCCESS {
                return Ok(());
            }
            if st_upd == ERR_SEC_INTERACTION_NOT_ALLOWED || st_upd == ERR_SEC_AUTH_FAILED {
                return Err("chave_temporariamente_indisponivel".into());
            }
            return Err(format!("Keychain indisponivel ao atualizar (OSStatus {st_upd})"));
        }
        if status == ERR_SEC_INTERACTION_NOT_ALLOWED || status == ERR_SEC_AUTH_FAILED {
            return Err("chave_temporariamente_indisponivel".into());
        }
        Err(format!("Keychain indisponivel ao salvar (OSStatus {status})"))
    }

    pub fn ler_bytes(service: &str, account: &str) -> Result<Option<Vec<u8>>, String> {
        let (query, _svc, _acc) = base_query(service, account)?;
        unsafe {
            CFDictionarySetValue(query.0 as CFMutableDictionaryRef, kSecReturnData, kCFBooleanTrue);
            CFDictionarySetValue(query.0 as CFMutableDictionaryRef, kSecMatchLimit, kSecMatchLimitOne);
        }
        let mut out: CFTypeRef = ptr::null();
        let status = unsafe { SecItemCopyMatching(query.0 as CFDictionaryRef, &mut out) };
        if status == ERR_SEC_ITEM_NOT_FOUND {
            return Ok(None);
        }
        if status == ERR_SEC_INTERACTION_NOT_ALLOWED || status == ERR_SEC_AUTH_FAILED {
            return Err("chave_temporariamente_indisponivel".into());
        }
        if status != ERR_SEC_SUCCESS {
            return Err(format!("Keychain indisponivel ao ler (OSStatus {status})"));
        }
        let _guard = CfGuard(out);
        if out.is_null() {
            return Ok(None);
        }
        let len = unsafe { CFDataGetLength(out as CFDataRef) };
        if len <= 0 {
            return Ok(None);
        }
        let ptr_bytes = unsafe { CFDataGetBytePtr(out as CFDataRef) };
        if ptr_bytes.is_null() {
            return Ok(None);
        }
        let slice = unsafe { std::slice::from_raw_parts(ptr_bytes, len as usize) };
        Ok(Some(slice.to_vec()))
    }

    pub fn verificar_estado_chave(service: &str, account: &str) -> EstadoChaveCofre {
        let Ok((query, _svc, _acc)) = base_query(service, account) else {
            return EstadoChaveCofre::ErroCofre;
        };
        unsafe {
            CFDictionarySetValue(query.0 as CFMutableDictionaryRef, kSecMatchLimit, kSecMatchLimitOne);
        }
        let mut out: CFTypeRef = ptr::null();
        let status = unsafe { SecItemCopyMatching(query.0 as CFDictionaryRef, &mut out) };
        if !out.is_null() {
            let _guard = CfGuard(out);
        }
        match status {
            ERR_SEC_SUCCESS => EstadoChaveCofre::Presente,
            ERR_SEC_ITEM_NOT_FOUND => EstadoChaveCofre::Ausente,
            ERR_SEC_INTERACTION_NOT_ALLOWED | ERR_SEC_AUTH_FAILED => {
                EstadoChaveCofre::TemporariamenteIndisponivel
            }
            _ => EstadoChaveCofre::ErroCofre,
        }
    }

    pub fn salvar(service: &str, account: &str, valor: &str) -> Result<(), String> {
        salvar_bytes(service, account, valor.as_bytes())
    }

    pub fn ler(service: &str, account: &str) -> Result<Option<String>, String> {
        match ler_bytes(service, account)? {
            Some(bytes) => String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| "dados corrompidos no Keychain".into()),
            None => Ok(None),
        }
    }

    pub fn apagar(service: &str, account: &str) -> Result<(), String> {
        let (query, _svc, _acc) = base_query(service, account)?;
        let status = unsafe { SecItemDelete(query.0 as CFDictionaryRef) };
        if status == ERR_SEC_SUCCESS || status == ERR_SEC_ITEM_NOT_FOUND {
            Ok(())
        } else {
            Err(format!("Keychain indisponivel ao limpar (OSStatus {status})"))
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod macos {
    use super::EstadoChaveCofre;
    // Sem fallback inseguro: se o cofre nativo da plataforma não estiver implementado, retorna indisponível.
    pub fn disponivel(_service: &str) -> bool {
        false
    }
    pub fn salvar_bytes(_service: &str, _account: &str, _bytes: &[u8]) -> Result<(), String> {
        Err("Armazenamento seguro nativo indisponivel nesta plataforma.".into())
    }
    pub fn ler_bytes(_service: &str, _account: &str) -> Result<Option<Vec<u8>>, String> {
        Err("Armazenamento seguro nativo indisponivel nesta plataforma.".into())
    }
    pub fn verificar_estado_chave(_service: &str, _account: &str) -> EstadoChaveCofre {
        EstadoChaveCofre::ErroCofre
    }
    pub fn salvar(_service: &str, _account: &str, _valor: &str) -> Result<(), String> {
        Err("Armazenamento seguro nativo indisponivel nesta plataforma.".into())
    }
    pub fn ler(_service: &str, _account: &str) -> Result<Option<String>, String> {
        Err("Armazenamento seguro nativo indisponivel nesta plataforma.".into())
    }
    pub fn apagar(_service: &str, _account: &str) -> Result<(), String> {
        Ok(())
    }
}

pub const KEYCHAIN_SERVICE: &str = "app.dito.desktop.session";
pub const KEYCHAIN_ACCOUNT: &str = "sessao_ativa";
pub const KEYCHAIN_CONTENT_SERVICE: &str = "app.dito.desktop.content-key";

pub fn keychain_disponivel() -> bool {
    macos::disponivel(KEYCHAIN_SERVICE)
}

pub fn content_keychain_disponivel() -> bool {
    macos::disponivel(KEYCHAIN_CONTENT_SERVICE)
}

pub fn salvar_sessao_keychain(payload_json: &str) -> Result<(), String> {
    macos::salvar(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT, payload_json)
}

pub fn ler_sessao_keychain() -> Result<Option<String>, String> {
    macos::ler(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
}

pub fn apagar_sessao_keychain() -> Result<(), String> {
    macos::apagar(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
}

pub fn salvar_chave_conteudo_keychain(account: &str, key_bytes: &[u8]) -> Result<(), String> {
    macos::salvar_bytes(KEYCHAIN_CONTENT_SERVICE, account, key_bytes)
}

pub fn ler_chave_conteudo_keychain(account: &str) -> Result<Option<Vec<u8>>, String> {
    macos::ler_bytes(KEYCHAIN_CONTENT_SERVICE, account)
}

pub fn apagar_chave_conteudo_keychain(account: &str) -> Result<(), String> {
    macos::apagar(KEYCHAIN_CONTENT_SERVICE, account)
}

pub fn verificar_chave_conteudo_keychain(account: &str) -> EstadoChaveCofre {
    macos::verificar_estado_chave(KEYCHAIN_CONTENT_SERVICE, account)
}
