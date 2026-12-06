"""Motor asíncrono de SQLite y transacciones de escritura serializadas."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from weakref import WeakKeyDictionary

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import (
    AsyncAttrs,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase


class Base(AsyncAttrs, DeclarativeBase):
    """Base declarativa de SQLAlchemy 2.0 para todas las entidades."""


_WRITER_LOCKS: WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock] = (
    WeakKeyDictionary()
)


def _is_memory_database(database_url: str) -> bool:
    return ":memory:" in database_url or "mode=memory" in database_url


def create_sqlite_engine(database_url: str) -> AsyncEngine:
    """Crea el motor asíncrono y configura los PRAGMAs en cada conexión."""
    engine = create_async_engine(database_url)
    is_memory = _is_memory_database(database_url)

    @event.listens_for(engine.sync_engine, "connect")
    def _configure_sqlite(dbapi_connection: object, _connection_record: object) -> None:
        cursor = dbapi_connection.cursor()
        try:
            if not is_memory:
                cursor.execute("PRAGMA journal_mode = WAL")
            cursor.execute("PRAGMA busy_timeout = 5000")
            cursor.execute("PRAGMA synchronous = NORMAL")
            cursor.execute("PRAGMA foreign_keys = ON")
        finally:
            cursor.close()

    return engine


def create_session_factory(
    engine: AsyncEngine,
) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        engine,
        expire_on_commit=False,
        class_=AsyncSession,
    )


def _writer_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    lock = _WRITER_LOCKS.get(loop)
    if lock is None:
        lock = asyncio.Lock()
        _WRITER_LOCKS[loop] = lock
    return lock


@asynccontextmanager
async def write_transaction(session: AsyncSession) -> AsyncIterator[AsyncSession]:
    """Abre una transacción de escritura con ``BEGIN IMMEDIATE``.

    El lock de proceso evita que dos corrutinas del backend compitan por el
    escritor de SQLite. La sesión debe llegar sin una transacción abierta y
    toda la operación debe mantenerse corta, sin I/O externo dentro del bloque.
    """
    if session.in_transaction():
        raise RuntimeError(
            "write_transaction requiere una sesión sin transacción abierta"
        )

    async with _writer_lock():
        await session.execute(text("BEGIN IMMEDIATE"))
        try:
            yield session
        except BaseException:
            await session.rollback()
            raise
        else:
            await session.commit()


async def init_db(engine: AsyncEngine) -> None:
    """Crea tablas e índices declarados en ``Base.metadata``."""
    from . import models  # noqa: F401  # registra las entidades en el metadata

    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
