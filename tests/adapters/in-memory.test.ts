import { makeInMemoryRepository } from "../../src/adapters/outbound/document/in-memory";
import { documentRepositoryContract, sharedHistoryContract } from "../contract/document-repository";

documentRepositoryContract("in-memory", makeInMemoryRepository);
sharedHistoryContract("in-memory", makeInMemoryRepository);
