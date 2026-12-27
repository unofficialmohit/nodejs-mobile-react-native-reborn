package com.nodejsmobilereborn

import android.content.Context
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.util.zip.ZipInputStream

/**
 * The Node.js project of the app. It is packaged as a single archive and has to
 * be unpacked, because Node.js can only read regular files.
 */
internal object NodeProject {
  private const val ARCHIVE = "nodejs-mobile/project.zip"
  private const val ARCHIVE_HASH = "nodejs-mobile/project.sha256"

  /** Directories that nodejs-mobile-react-native created and that are unused now. */
  private val LEGACY_DIRECTORIES =
    listOf("nodejs-project", "nodejs-builtin_modules", "nodejs-project-trash")

  /** Returns the project directory. Unpacks it first if its content has changed. */
  fun prepare(context: Context): File {
    // The project can always be unpacked again, so it does not belong in backups.
    val root = File(context.noBackupFilesDir, "nodejs-mobile")
    val project = File(root, "nodejs-project")
    val installedHash = File(root, "project.sha256")

    val hash = try {
      context.assets.open(ARCHIVE_HASH).use { it.readBytes().decodeToString().trim() }
    } catch (error: FileNotFoundException) {
      throw IOException(
        "The app was built without a Node.js project. " +
          "Create nodejs-assets/nodejs-project in the root directory of the app, " +
          "for example with \"npx nodejs-mobile-react-native-reborn init\", and rebuild the app.",
        error,
      )
    }
    if (project.isDirectory && installedHash.isFile && installedHash.readText() == hash) {
      return project
    }

    // The hash is written last, so an interrupted update starts over next time.
    installedHash.delete()
    val incoming = File(root, "incoming")
    incoming.deleteRecursively()
    unpack(context, incoming)
    project.deleteRecursively()
    if (!incoming.renameTo(project)) {
      throw IOException("Cannot move the Node.js project to $project")
    }
    installedHash.writeText(hash)

    LEGACY_DIRECTORIES.forEach { File(context.filesDir, it).deleteRecursively() }
    return project
  }

  private fun unpack(context: Context, destination: File) {
    destination.mkdirs()
    val prefix = destination.canonicalPath + File.separator
    ZipInputStream(context.assets.open(ARCHIVE).buffered()).use { archive ->
      while (true) {
        val entry = archive.nextEntry ?: break
        val target = File(destination, entry.name)
        if (!target.canonicalPath.startsWith(prefix)) {
          throw IOException("Unexpected path in the Node.js project: ${entry.name}")
        }
        if (entry.isDirectory) {
          target.mkdirs()
        } else {
          target.parentFile?.mkdirs()
          target.outputStream().use { archive.copyTo(it, 64 * 1024) }
        }
      }
    }
  }
}
