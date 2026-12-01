import { makeInMemoryRepository } from "../../src/adapters/outbound/document/in-memory";
import { documentRepositoryContract } from "../contract/document-repository";

documentRepositoryContract("in-memory", makeInMemoryRepository);
