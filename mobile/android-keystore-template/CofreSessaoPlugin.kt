package app.dito.mobile.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Plugin Capacitor para o futuro app Android utilizando Android Keystore (AES-256-GCM).
 * Nenhuma chave de criptografia é exposta no código e não existe fallback para armazenamento desprotegido.
 * Contrato idêntico ao iOS Keychain (CofreSessao): disponivel, salvarSessao, lerSessao, limparSessao.
 */
@CapacitorPlugin(name = "CofreSessao")
class CofreSessaoPlugin : Plugin() {
    companion object {
        private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        private const val KEY_ALIAS = "app.dito.android.session.key"
        private const val PREFS_NAME = "dito_cofre_sessao_enc"
        private const val PREFS_KEY_PAYLOAD = "sessao_ativa_enc"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_BITS = 128
        private const val IV_BYTES = 12
    }

    private fun obterOuCriarChave(): SecretKey {
        val ks = KeyStore.getInstance(KEYSTORE_PROVIDER)
        ks.load(null)
        val existente = ks.getKey(KEY_ALIAS, null) as? SecretKey
        if (existente != null) return existente

        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()

        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        gen.init(spec)
        return gen.generateKey()
    }

    @PluginMethod
    fun disponivel(call: PluginCall) {
        try {
            val ks = KeyStore.getInstance(KEYSTORE_PROVIDER)
            ks.load(null)
            val res = JSObject()
            res.put("ok", true)
            res.put("backend", "android-keystore")
            call.resolve(res)
        } catch (e: Exception) {
            val res = JSObject()
            res.put("ok", false)
            res.put("backend", "android-keystore")
            call.resolve(res)
        }
    }

    @PluginMethod
    fun salvarSessao(call: PluginCall) {
        val payload = call.getString("data")
        if (payload.isNullOrEmpty()) {
            call.reject("Payload de sessao invalido.")
            return
        }
        try {
            val key = obterOuCriarChave()
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key)
            val iv = cipher.iv
            val ciphertext = cipher.doFinal(payload.toByteArray(StandardCharsets.UTF_8))

            val combined = ByteArray(iv.size + ciphertext.size)
            System.arraycopy(iv, 0, combined, 0, iv.size)
            System.arraycopy(ciphertext, 0, combined, iv.size, ciphertext.size)
            val encoded = Base64.encodeToString(combined, Base64.NO_WRAP)

            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val ok = prefs.edit().putString(PREFS_KEY_PAYLOAD, encoded).commit()
            if (!ok) {
                call.reject("Falha ao persistir sessao cifrada no Android.")
                return
            }
            val res = JSObject()
            res.put("ok", true)
            call.resolve(res)
        } catch (e: Exception) {
            // Sem fallback inseguro: falha explicitamente se Android Keystore estiver indisponível.
            call.reject("Android Keystore indisponivel ao salvar sessao.")
        }
    }

    @PluginMethod
    fun lerSessao(call: PluginCall) {
        try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val encoded = prefs.getString(PREFS_KEY_PAYLOAD, null)
            if (encoded.isNullOrEmpty()) {
                val res = JSObject()
                res.put("data", null)
                call.resolve(res)
                return
            }
            val combined = Base64.decode(encoded, Base64.NO_WRAP)
            if (combined.size <= IV_BYTES) {
                prefs.edit().remove(PREFS_KEY_PAYLOAD).apply()
                val res = JSObject()
                res.put("data", null)
                call.resolve(res)
                return
            }
            val iv = combined.copyOfRange(0, IV_BYTES)
            val ciphertext = combined.copyOfRange(IV_BYTES, combined.size)

            val ks = KeyStore.getInstance(KEYSTORE_PROVIDER)
            ks.load(null)
            val key = ks.getKey(KEY_ALIAS, null) as? SecretKey
            if (key == null) {
                prefs.edit().remove(PREFS_KEY_PAYLOAD).apply()
                val res = JSObject()
                res.put("data", null)
                call.resolve(res)
                return
            }
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
            val plain = String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8)

            val res = JSObject()
            res.put("data", plain)
            call.resolve(res)
        } catch (e: Exception) {
            call.reject("Android Keystore indisponivel ao ler sessao.")
        }
    }

    @PluginMethod
    fun limparSessao(call: PluginCall) {
        try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().remove(PREFS_KEY_PAYLOAD).commit()
            val res = JSObject()
            res.put("ok", true)
            call.resolve(res)
        } catch (e: Exception) {
            call.reject("Falha ao limpar sessao no Android.")
        }
    }
}
